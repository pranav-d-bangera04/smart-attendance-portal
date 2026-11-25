from mysql.connector.pooling import MySQLConnectionPool
from mysql.connector import Error
import os

_pool = None


def get_connection():
    """Return one connection from the shared MySQL pool."""
    global _pool

    if _pool is None:
        required = ("DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD")
        missing = [key for key in required if not os.getenv(key)]
        if missing:
            raise RuntimeError("Missing database settings: " + ", ".join(missing))

        _pool = MySQLConnectionPool(
            pool_name="attendance_pool",
            pool_size=5,
            host=os.environ["DB_HOST"],
            port=int(os.getenv("DB_PORT", "3306")),
            database=os.environ["DB_NAME"],
            user=os.environ["DB_USER"],
            password=os.environ["DB_PASSWORD"],
            autocommit=False,
        )

    connection = _pool.get_connection()
    with connection.cursor() as cursor:
        cursor.execute("SET time_zone = '+00:00'")
    return connection


