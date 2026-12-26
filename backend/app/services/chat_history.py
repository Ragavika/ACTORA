from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ChatMessage


def save_chat_turn(db: Session, prompt: str, response: str, source: str = "text") -> None:
    db.add_all([
        ChatMessage(role="user", content=prompt, source=source),
        ChatMessage(role="assistant", content=response, source=source),
    ])
    db.commit()


def list_chat_messages(db: Session) -> list[ChatMessage]:
    return list(
        db.scalars(
            select(ChatMessage).order_by(ChatMessage.created_at, ChatMessage.id)
        ).all()
    )


def clear_chat_messages(db: Session) -> None:
    db.query(ChatMessage).delete()
    db.commit()
