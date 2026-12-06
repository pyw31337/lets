CREATE TRIGGER IF NOT EXISTS lets_local_queue_no_remote_seed
BEFORE INSERT ON jobs
WHEN NEW.service IN ('law', 'law2', 'insu') AND NEW.status = 'pending'
BEGIN
  SELECT RAISE(ABORT, 'This work queue is owned by the local iMac SQLite collector');
END;

CREATE TRIGGER IF NOT EXISTS lets_local_queue_no_remote_claim
BEFORE UPDATE OF status ON jobs
WHEN NEW.service IN ('law', 'law2', 'insu') AND NEW.status = 'leased'
BEGIN
  SELECT RAISE(IGNORE);
END;
