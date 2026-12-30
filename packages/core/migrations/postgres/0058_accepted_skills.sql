ALTER TABLE "agent_skills" ADD COLUMN "accepted_name" text;--> statement-breakpoint
ALTER TABLE "agent_skills" ADD COLUMN "accepted_description" text;--> statement-breakpoint
ALTER TABLE "agent_skills" ADD COLUMN "accepted_body" text;--> statement-breakpoint
-- Someone's agent has been using the text of the moment, so it counts as accepted (ADR 0082).
UPDATE agent_skills SET
  accepted_name = (SELECT s.name FROM skills s WHERE s.id = agent_skills.skill_id),
  accepted_description = (SELECT s.description FROM skills s WHERE s.id = agent_skills.skill_id),
  accepted_body = (SELECT s.body FROM skills s WHERE s.id = agent_skills.skill_id)
WHERE EXISTS (
  SELECT 1 FROM skills s JOIN rooms r ON r.id = agent_skills.agent_id
  WHERE s.id = agent_skills.skill_id AND s.owner_person_id <> coalesce(r.person_id, '')
);
