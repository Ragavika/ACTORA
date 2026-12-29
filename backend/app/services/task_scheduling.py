from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import RecurringSchedule, Task
from app.scheduler.recurring import next_occurrence


def create_recurring_task(
    db: Session,
    *,
    user_id: str,
    title: str,
    description: str = "",
    priority: str,
    due_at: datetime,
    timezone_name: str,
    frequency: str,
    weekdays: list[int] | None = None,
) -> tuple[Task, RecurringSchedule]:
    if frequency not in {"daily", "weekdays", "weekly", "monthly"}:
        raise HTTPException(status_code=422, detail="Choose a supported repeat schedule.")
    if due_at.utcoffset() is None:
        raise HTTPException(status_code=422, detail="Deadline must include a timezone.")
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError as error:
        raise HTTPException(status_code=422, detail="Choose a valid timezone.") from error
    local_deadline = due_at.astimezone(zone)
    utc_deadline = due_at.astimezone(timezone.utc)
    if utc_deadline <= datetime.now(timezone.utc):
        raise HTTPException(status_code=422, detail="The first recurring deadline must be in the future.")

    repeat_days = weekdays or []
    if any(day < 0 or day > 6 for day in repeat_days) or len(set(repeat_days)) != len(repeat_days):
        raise HTTPException(status_code=422, detail="Choose valid, unique weekdays.")
    if frequency == "weekdays":
        repeat_days = [0, 1, 2, 3, 4]
    elif frequency == "weekly" and not repeat_days:
        repeat_days = [local_deadline.weekday()]

    schedule = RecurringSchedule(
        user_id=user_id,
        title=title,
        description=description,
        priority=priority,
        frequency=frequency,
        weekdays=",".join(str(day) for day in sorted(repeat_days)),
        day_of_month=local_deadline.day,
        local_time=local_deadline.timetz().replace(tzinfo=None),
        timezone=timezone_name,
        next_occurrence_at=utc_deadline,
    )
    db.add(schedule)
    db.flush()

    task = Task(
        user_id=user_id,
        title=title,
        description=description,
        priority=priority,
        due="Scheduled",
        due_at=utc_deadline,
        recurrence_id=schedule.id,
        occurrence_at=utc_deadline,
        state="pending",
    )
    db.add(task)
    schedule.next_occurrence_at = next_occurrence(schedule, utc_deadline)
    return task, schedule
