USE nmamit_attendance;

-- Keep historical GPS data, but make geofence columns optional for new sessions.
SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema=DATABASE() AND table_name='attendance_sessions'
     AND column_name IN ('geofence_latitude','geofence_longitude')) = 2,
  'ALTER TABLE attendance_sessions MODIFY geofence_latitude DECIMAL(10,7) NULL, MODIFY geofence_longitude DECIMAL(10,7) NULL',
  'SELECT 1'
);
PREPARE remove_session_geofence FROM @sql;
EXECUTE remove_session_geofence;
DEALLOCATE PREPARE remove_session_geofence;

ALTER TABLE attendance_records
  MODIFY latitude DECIMAL(10,7) NULL,
  MODIFY longitude DECIMAL(10,7) NULL;
