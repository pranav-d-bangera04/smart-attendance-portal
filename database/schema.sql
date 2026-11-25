CREATE DATABASE IF NOT EXISTS nmamit_attendance
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE nmamit_attendance;

CREATE TABLE users (
  id CHAR(36) PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  usn VARCHAR(32) NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('faculty','student') NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_login_sessions (
  user_id CHAR(36) PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE classes (
  id CHAR(36) PRIMARY KEY,
  faculty_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  code VARCHAR(32) NOT NULL,
  section VARCHAR(64) NOT NULL,
  room VARCHAR(64) NOT NULL DEFAULT '',
  class_days VARCHAR(40) NOT NULL DEFAULT '',
  start_time TIME NULL,
  end_time TIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (faculty_id) REFERENCES users(id),
  INDEX idx_classes_faculty (faculty_id)
);

CREATE TABLE class_schedule (
  class_id CHAR(36) NOT NULL,
  weekday ENUM('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday') NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  PRIMARY KEY (class_id, weekday),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
);
CREATE TABLE subjects (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  code VARCHAR(32) NOT NULL UNIQUE
);

CREATE TABLE class_subjects (
  class_id CHAR(36) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  PRIMARY KEY (class_id, subject_id),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
);

CREATE TABLE enrollments (
  class_id CHAR(36) NOT NULL,
  student_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (class_id, student_id),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE student_sections (
  student_id CHAR(36) NOT NULL,
  section VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, section),
  INDEX idx_student_sections_section (section),
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE attendance_sessions (
  id CHAR(36) PRIMARY KEY,
  faculty_id CHAR(36) NOT NULL,
  class_id CHAR(36) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  starts_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  ended_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (faculty_id) REFERENCES users(id),
  FOREIGN KEY (class_id, subject_id) REFERENCES class_subjects(class_id, subject_id),
  INDEX idx_sessions_class (class_id, starts_at),
  INDEX idx_sessions_faculty (faculty_id, starts_at)
);

CREATE TABLE attendance_records (
  id CHAR(36) PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  class_id CHAR(36) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  student_id CHAR(36) NOT NULL,
  status ENUM('verified','suspicious') NOT NULL,
  review_status ENUM('not_required','pending','approved','rejected') NOT NULL,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_session_student (session_id, student_id),
  FOREIGN KEY (session_id) REFERENCES attendance_sessions(id),
  FOREIGN KEY (class_id, subject_id) REFERENCES class_subjects(class_id, subject_id),
  FOREIGN KEY (student_id) REFERENCES users(id),
  INDEX idx_records_class (class_id, submitted_at),
  INDEX idx_records_review (review_status, submitted_at)
);




