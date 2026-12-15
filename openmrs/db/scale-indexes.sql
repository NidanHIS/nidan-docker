-- Indexes for high-volume sites (2,000-3,000 patients a day).
-- Safe to run any number of times; changes no data. Apply on every OpenMRS database:
--   docker exec -i nidan-openmrs-db sh -c 'mariadb -uroot -p"$MYSQL_ROOT_PASSWORD" openmrs' < openmrs/db/scale-indexes.sql
--
-- queue_entry: the doctor queue asks "open entries in this status" and "finished since
-- midnight" every few seconds. Out of the box only foreign-key indexes exist, so those
-- filters scanned every entry of the queue (~7,500 new rows a day, millions a year).
CREATE INDEX IF NOT EXISTS nidan_qe_status_ended ON queue_entry (status, ended_at);
CREATE INDEX IF NOT EXISTS nidan_qe_started_at ON queue_entry (started_at);
CREATE INDEX IF NOT EXISTS nidan_qe_ended_at ON queue_entry (ended_at);

-- visit: queue numbers (tokens) count today's visits at a location up to a start time.
CREATE INDEX IF NOT EXISTS nidan_visit_location_started ON visit (location_id, date_started);
