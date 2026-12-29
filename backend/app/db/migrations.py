from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine


def ensure_user_ownership_columns(engine: Engine) -> None:
    owned_tables = ("tasks", "chat_messages")
    with engine.begin() as connection:
        existing_tables = set(inspect(connection).get_table_names())
        for table_name in owned_tables:
            if table_name not in existing_tables:
                continue
            columns = {column["name"] for column in inspect(connection).get_columns(table_name)}
            if "user_id" not in columns:
                connection.execute(text(
                    f'ALTER TABLE "{table_name}" ADD COLUMN user_id VARCHAR(36) '
                    'REFERENCES users(id) ON DELETE CASCADE'
                ))
            connection.execute(text(
                f'CREATE INDEX IF NOT EXISTS "ix_{table_name}_user_id" '
                f'ON "{table_name}" (user_id)'
            ))

        task_columns = {column["name"] for column in inspect(connection).get_columns("tasks")}
        datetime_type = (
            "TIMESTAMP WITH TIME ZONE"
            if connection.dialect.name == "postgresql"
            else "DATETIME"
        )
        new_task_columns = {
            "due_at": datetime_type,
            "recurrence_id": (
                "VARCHAR(36) REFERENCES recurring_schedules(id) ON DELETE SET NULL"
            ),
            "occurrence_at": datetime_type,
        }
        for column_name, column_type in new_task_columns.items():
            if column_name not in task_columns:
                connection.execute(text(
                    f'ALTER TABLE "tasks" ADD COLUMN "{column_name}" {column_type}'
                ))
        chat_columns = {column["name"] for column in inspect(connection).get_columns("chat_messages")}
        if "conversation_id" not in chat_columns:
            connection.execute(text(
                'ALTER TABLE "chat_messages" ADD COLUMN conversation_id VARCHAR(36) '
                'REFERENCES chat_conversations(id) ON DELETE CASCADE'
            ))
        connection.execute(text(
            'CREATE INDEX IF NOT EXISTS "ix_chat_messages_conversation_id" '
            'ON "chat_messages" (conversation_id)'
        ))
        connection.execute(text(
            'CREATE INDEX IF NOT EXISTS "ix_tasks_due_at" ON "tasks" (due_at)'
        ))
        connection.execute(text(
            'CREATE INDEX IF NOT EXISTS "ix_tasks_recurrence_id" ON "tasks" (recurrence_id)'
        ))
        connection.execute(text(
            'CREATE UNIQUE INDEX IF NOT EXISTS "uq_tasks_recurrence_occurrence" '
            'ON "tasks" (recurrence_id, occurrence_at)'
        ))


def ensure_task_assistant_columns(engine: Engine) -> None:
    additions = {
        "tasks": {"description": "TEXT NOT NULL DEFAULT ''"},
        "recurring_schedules": {"description": "TEXT NOT NULL DEFAULT ''"},
        "chat_conversations": {
            "task_id": "VARCHAR(36) REFERENCES tasks(id) ON DELETE CASCADE",
        },
    }
    with engine.begin() as connection:
        existing_tables = set(inspect(connection).get_table_names())
        for table_name, columns_to_add in additions.items():
            if table_name not in existing_tables:
                continue
            existing_columns = {
                column["name"] for column in inspect(connection).get_columns(table_name)
            }
            for column_name, column_type in columns_to_add.items():
                if column_name not in existing_columns:
                    connection.execute(text(
                        f'ALTER TABLE "{table_name}" ADD COLUMN "{column_name}" {column_type}'
                    ))

        if "chat_conversations" in existing_tables:
            inspector = inspect(connection)
            has_task_unique_constraint = any(
                item.get("column_names") == ["task_id"]
                for item in inspector.get_unique_constraints("chat_conversations")
            )
            has_task_unique_index = any(
                item.get("unique")
                and item.get("column_names") == ["task_id"]
                for item in inspector.get_indexes("chat_conversations")
            )
            if not has_task_unique_constraint and not has_task_unique_index:
                connection.execute(text(
                    'CREATE UNIQUE INDEX IF NOT EXISTS "uq_chat_conversations_task_id" '
                    'ON "chat_conversations" (task_id) WHERE task_id IS NOT NULL'
                ))
