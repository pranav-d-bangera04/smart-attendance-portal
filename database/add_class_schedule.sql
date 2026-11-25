USE nmamit_attendance;

CREATE TABLE IF NOT EXISTS class_schedule (
  class_id CHAR(36) NOT NULL,
  weekday ENUM('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday') NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  PRIMARY KEY (class_id, weekday),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS student_sections (
  student_id CHAR(36) NOT NULL,
  section VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, section),
  INDEX idx_student_sections_section (section),
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
);

INSERT IGNORE INTO student_sections (student_id,section)
SELECT DISTINCT e.student_id,c.section
FROM enrollments e
JOIN classes c ON c.id=e.class_id;
