from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ChatMessage


def save_chat_turn(
    db: Session,
    user_id: str,
    prompt: str,
    response: str,
    source: str = "text",
) -> None:
    db.add_all([
        ChatMessage(user_id=user_id, role="user", content=prompt, source=source),
        ChatMessage(user_id=user_id, role="assistant", content=response, source=source),
    ])
    db.commit()


def list_chat_messages(db: Session, user_id: str) -> list[ChatMessage]:
    return list(
        db.scalars(
            select(ChatMessage)
            .where(ChatMessage.user_id == user_id)
            .order_by(ChatMessage.created_at, ChatMessage.id)
        ).all()
    )


def clear_chat_messages(db: Session, user_id: str) -> None:
    db.query(ChatMessage).filter(ChatMessage.user_id == user_id).delete()
    db.commit()
