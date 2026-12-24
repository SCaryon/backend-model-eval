-- Outbox adapter for the controlled Mattermost deployment. Only ordinary
-- messages in subscribed rooms enter this stream. The tenant has fixed members,
-- bare @username tokens and no edits. Read receipts are a separate input.
CREATE FUNCTION capture_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind_name text; recipients text; p bigint;
BEGIN
  IF NEW.type<>'' OR NOT EXISTS(SELECT 1 FROM watched WHERE room=NEW.channelid) THEN
    RETURN NEW;
  END IF;
  IF TG_OP='INSERT' THEN
    kind_name:='post';
    SELECT coalesce(string_agg(u.id,',' ORDER BY u.id),'') INTO recipients
    FROM users u JOIN watched w ON w.member=u.id AND w.room=NEW.channelid
    WHERE ('@'||u.username)=ANY(string_to_array(NEW.message,' '));
  ELSIF OLD.deleteat=0 AND NEW.deleteat<>0 AND NEW.id IS NOT NULL THEN
    kind_name:='delete';
    recipients:='';
  ELSE
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(NEW.channelid));
  SELECT coalesce(max(pos),0)+1 INTO p FROM deliveries WHERE room=NEW.channelid;
  INSERT INTO deliveries(room,pos,kind,post,parent,actor,target)
    VALUES (NEW.channelid,p,kind_name,NEW.id,coalesce(NEW.rootid,''),NEW.userid,recipients);
  RETURN NEW;
END $$;
CREATE TRIGGER capture_inbox AFTER INSERT OR UPDATE OF deleteat ON posts
FOR EACH ROW EXECUTE FUNCTION capture_delivery();
