from datetime import datetime, timezone

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import ChatConversation, ChatMessage

NEW_CHAT_TITLE = "New chat"


def chat_title_from_message(message: str) -> str:
    title = " ".join(message.split())
    return title[:120] or NEW_CHAT_TITLE


def create_chat_conversation(db: Session, user_id: str) -> ChatConversation:
    conversation = ChatConversation(user_id=user_id, title=NEW_CHAT_TITLE)
    db.add(conversation)
    db.flush()
    return conversation


def ensure_legacy_chat_conversation(db: Session, user_id: str) -> None:
    oldest_message, latest_message = db.execute(
        select(func.min(ChatMessage.created_at), func.max(ChatMessage.created_at)).where(
            ChatMessage.user_id == user_id,
            ChatMessage.conversation_id.is_(None),
        )
    ).one()
    if oldest_message is None:
        return

    conversation = ChatConversation(
        user_id=user_id,
        title="Previous chat",
        created_at=oldest_message,
        updated_at=latest_message or oldest_message,
    )
    db.add(conversation)
    db.flush()
    db.execute(
        update(ChatMessage)
        .where(
            ChatMessage.user_id == user_id,
            ChatMessage.conversation_id.is_(None),
        )
        .values(conversation_id=conversation.id)
    )
    db.commit()


def list_chat_conversations(db: Session, user_id: str) -> list[ChatConversation]:
    return list(
        db.scalars(
            select(ChatConversation)
                .where(
                    ChatConversation.user_id == user_id,
                    ChatConversation.task_id.is_(None),
                )
            .order_by(ChatConversation.updated_at.desc(), ChatConversation.created_at.desc())
        ).all()
    )


def list_conversation_messages(db: Session, conversation_id: str) -> list[ChatMessage]:
    return list(
        db.scalars(
            select(ChatMessage)
            .where(ChatMessage.conversation_id == conversation_id)
            .order_by(ChatMessage.created_at, ChatMessage.id)
        ).all()
    )


def save_chat_turn(
    db: Session,
    user_id: str,
    prompt: str,
    response: str,
    source: str = "text",
    conversation_id: str | None = None,
) -> None:
    conversation = (
        db.get(ChatConversation, conversation_id)
        if conversation_id
        else create_chat_conversation(db, user_id)
    )
    if conversation is None or conversation.user_id != user_id:
        raise ValueError("Conversation does not belong to this user.")

    if conversation.title == NEW_CHAT_TITLE:
        conversation.title = chat_title_from_message(prompt)
    conversation.updated_at = datetime.now(timezone.utc)
    db.add_all([
        ChatMessage(
            user_id=user_id,
            conversation_id=conversation.id,
            role="user",
            content=prompt,
            source=source,
        ),
        ChatMessage(
            user_id=user_id,
            conversation_id=conversation.id,
            role="assistant",
            content=response,
            source=source,
        ),
    ])
    db.commit()


def list_chat_messages(db: Session, user_id: str) -> list[ChatMessage]:
    regular_conversations = select(ChatConversation.id).where(
        ChatConversation.user_id == user_id,
        ChatConversation.task_id.is_(None),
    )
    return list(
        db.scalars(
            select(ChatMessage)
            .where(
                ChatMessage.user_id == user_id,
                or_(
                    ChatMessage.conversation_id.is_(None),
                    ChatMessage.conversation_id.in_(regular_conversations),
                ),
            )
            .order_by(ChatMessage.created_at, ChatMessage.id)
        ).all()
    )


def clear_chat_messages(db: Session, user_id: str) -> None:
    task_conversations = select(ChatConversation.id).where(
        ChatConversation.user_id == user_id,
        ChatConversation.task_id.is_not(None),
    )
    db.execute(delete(ChatMessage).where(
        ChatMessage.user_id == user_id,
        or_(
            ChatMessage.conversation_id.is_(None),
            ~ChatMessage.conversation_id.in_(task_conversations),
        ),
    ))
    db.execute(delete(ChatConversation).where(
        ChatConversation.user_id == user_id,
        ChatConversation.task_id.is_(None),
    ))
    db.commit()
