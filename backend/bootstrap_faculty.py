from getpass import getpass
from uuid import uuid4

from dotenv import load_dotenv
from werkzeug.security import generate_password_hash

from .db import get_connection

load_dotenv()


def main():
    name = input("Faculty full name: ").strip()
    email = input("College email: ").strip().lower()
    password = getpass("Password (minimum 8 characters): ")
    if not name or not email or len(password) < 8:
        raise SystemExit("Name, email, and an 8-character password are required.")

    connection = get_connection()
    try:
        cursor = connection.cursor()
        cursor.execute(
            """INSERT INTO users
               (id,full_name,email,password_hash,role)
               VALUES (%s,%s,%s,%s,'faculty')""",
            (str(uuid4()), name, email, generate_password_hash(password, method="scrypt")),
        )
        connection.commit()
        print("Faculty account created.")
    finally:
        connection.close()


if __name__ == "__main__":
    main()
