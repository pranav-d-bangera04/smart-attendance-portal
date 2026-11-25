USE nmamit_attendance;

-- Keep only the latest login session for each account.
CREATE TABLE IF NOT EXISTS user_login_sessions (
  user_id CHAR(36) PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
