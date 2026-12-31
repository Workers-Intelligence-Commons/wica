ALTER TABLE `agent_skills` ADD `accepted_name` text;--> statement-breakpoint
ALTER TABLE `agent_skills` ADD `accepted_description` text;--> statement-breakpoint
ALTER TABLE `agent_skills` ADD `accepted_body` text;--> statement-breakpoint
-- A skill of someone else that nobody shares with the person any more leaves their agents: its text
-- may have changed since, where they could not read it. A room whose person is not known yet waits
-- for the object that says it (ADR 0082).
DELETE FROM agent_skills WHERE (agent_id, skill_id) IN (
  SELECT a.agent_id, a.skill_id FROM agent_skills a
  JOIN skills s ON s.id = a.skill_id JOIN rooms r ON r.id = a.agent_id
  WHERE s.owner_person_id <> r.person_id AND NOT EXISTS (
    SELECT 1 FROM skill_access x WHERE x.skill_id = a.skill_id AND (
      x.person_id = r.person_id
      OR (x.person_id IS NULL AND x.organization_id IS NULL)
      OR x.organization_id IN (
        SELECT organization_id FROM memberships WHERE person_id = r.person_id
        UNION SELECT organization_id FROM temporary_roles
          WHERE person_id = r.person_id AND role <> 'none' AND until > CAST(strftime('%s', 'now') AS integer) * 1000
      )
    )
  )
);--> statement-breakpoint
-- Someone's agent has been using the text of the moment, so it counts as accepted (ADR 0082).
UPDATE agent_skills SET
  accepted_name = (SELECT s.name FROM skills s WHERE s.id = agent_skills.skill_id),
  accepted_description = (SELECT s.description FROM skills s WHERE s.id = agent_skills.skill_id),
  accepted_body = (SELECT s.body FROM skills s WHERE s.id = agent_skills.skill_id)
WHERE EXISTS (
  SELECT 1 FROM skills s JOIN rooms r ON r.id = agent_skills.agent_id
  WHERE s.id = agent_skills.skill_id AND s.owner_person_id <> r.person_id
);
