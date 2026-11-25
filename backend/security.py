from functools import wraps
from flask import current_app, g, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash
from .db import get_connection


def _serializer(salt):
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=salt)


def hash_password(password):
    return generate_password_hash(password, method="scrypt")


def verify_password(password_hash, password):
    return check_password_hash(password_hash, password)


def create_access_token(user, session_id):
    return _serializer("nmamit-access-v1").dumps({
        "sub": user["id"],
        "role": user["role"],
        "name": user["full_name"],
        "sid": session_id,
    })


def read_access_token(token):
    return _serializer("nmamit-access-v1").loads(token, max_age=8 * 60 * 60)


def create_qr_token(session_id, class_id, subject_id):
    return _serializer("nmamit-qr-v1").dumps({
        "session_id": session_id,
        "class_id": class_id,
        "subject_id": subject_id,
    })


def read_qr_token(token):
    return _serializer("nmamit-qr-v1").loads(token, max_age=120)


def auth_required(role=None):
    def decorator(handler):
        @wraps(handler)
        def wrapped(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            if not header.startswith("Bearer "):
                return {"error": "Sign in is required."}, 401

            try:
                claims = read_access_token(header[7:])
            except (BadSignature, SignatureExpired):
                return {"error": "Your sign-in expired. Sign in again."}, 401

            connection = get_connection()
            cursor = connection.cursor()
            try:
                cursor.execute(
                    "SELECT session_id FROM user_login_sessions WHERE user_id=%s",
                    (claims.get("sub"),),
                )
                active_session = cursor.fetchone()
            finally:
                cursor.close()
                connection.close()

            if not active_session or active_session[0] != claims.get("sid"):
                return {"error": "This account was signed in on another device. Sign in again."}, 401

            if role and claims.get("role") != role:
                return {"error": "You do not have permission for this action."}, 403

            g.user = claims
            return handler(*args, **kwargs)
        return wrapped
    return decorator
