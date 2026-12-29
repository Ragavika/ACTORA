import calendar
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import RecurringSchedule, Task


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def next_occurrence(schedule: RecurringSchedule, previous: datetime) -> datetime:
    zone = ZoneInfo(schedule.timezone)
    local_previous = _as_utc(previous).astimezone(zone)
    next_day: date

    if schedule.frequency == "daily":
        next_day = local_previous.date() + timedelta(days=1)
    elif schedule.frequency == "weekdays":
        next_day = local_previous.date() + timedelta(days=1)
        while next_day.weekday() >= 5:
            next_day += timedelta(days=1)
    elif schedule.frequency == "weekly":
        weekdays = {int(day) for day in schedule.weekdays.split(",") if day}
        if not weekdays:
            weekdays = {local_previous.weekday()}
        days_ahead = min(
            ((weekday - local_previous.weekday()) % 7) or 7
            for weekday in weekdays
        )
        next_day = local_previous.date() + timedelta(days=days_ahead)
    elif schedule.frequency == "monthly":
        year = local_previous.year + (1 if local_previous.month == 12 else 0)
        month = 1 if local_previous.month == 12 else local_previous.month + 1
        last_day = calendar.monthrange(year, month)[1]
        next_day = date(year, month, min(schedule.day_of_month, last_day))
    else:
        raise ValueError(f"Unsupported recurrence frequency: {schedule.frequency}")

    next_local = datetime.combine(next_day, schedule.local_time).replace(tzinfo=zone)
    round_trip = next_local.astimezone(timezone.utc).astimezone(zone)
    if round_trip.replace(tzinfo=None) != next_local.replace(tzinfo=None):
        next_local = round_trip
    return next_local.astimezone(timezone.utc)


def materialize_due_occurrences(db: Session, now: datetime | None = None) -> int:
    current_time = _as_utc(now or datetime.now(timezone.utc))
    schedules = db.scalars(
        select(RecurringSchedule)
        .where(
            RecurringSchedule.active.is_(True),
            RecurringSchedule.next_occurrence_at <= current_time,
        )
        .with_for_update(skip_locked=True)
    ).all()

    created_count = 0
    for schedule in schedules:
        occurrence = _as_utc(schedule.next_occurrence_at)
        while occurrence <= current_time:
            db.add(Task(
                user_id=schedule.user_id,
                title=schedule.title,
                description=schedule.description,
                priority=schedule.priority,
                due="Scheduled",
                due_at=occurrence,
                recurrence_id=schedule.id,
                occurrence_at=occurrence,
                state="pending",
            ))
            occurrence = next_occurrence(schedule, occurrence)
            schedule.next_occurrence_at = occurrence
            created_count += 1

    if created_count:
        db.commit()
    return created_count
