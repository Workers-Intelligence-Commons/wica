// Wica's SQLite migrations, bundled for the Durable Objects, which migrate their own database.
// Wrangler loads the `.sql` files as text (see `rules` in wrangler.jsonc).

import journal from '@workers-intelligence-commons/wica-core/migrations/sqlite/meta/_journal.json'
import m0000 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0000_health.sql'
import m0001 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0001_auth.sql'
import m0002 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0002_orgs_quotas_consent.sql'
import m0003 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0003_secrets.sql'
import m0004 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0004_sync.sql'
import m0005 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0005_machines.sql'
import m0006 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0006_agents.sql'
import m0007 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0007_lineage_charges.sql'
import m0008 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0008_directory_groups.sql'
import m0009 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0009_machine_endpoints.sql'
import m0010 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0010_background_calls.sql'
import m0011 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0011_connectors.sql'
import m0012 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0012_call_holds_and_sign_in_servers.sql'
import m0013 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0013_machine_visibility.sql'
import m0014 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0014_rename_values_to_wica.sql'
import m0015 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0015_model_access.sql'
import m0016 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0016_conversations.sql'
import m0017 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0017_connector_accounts.sql'
import m0018 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0018_skills.sql'
import m0019 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0019_model_installation.sql'
import m0020 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0020_trash.sql'
import m0021 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0021_identity_emails.sql'
import m0022 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0022_connector_labels.sql'
import m0023 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0023_agent_connectors_and_rewrites.sql'
import m0024 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0024_no_branches.sql'
import m0025 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0025_setup_ended.sql'
import m0026 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0026_sign_up.sql'
import m0027 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0027_one_authorization.sql'
import m0028 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0028_model_servers_and_no_claude_subscriptions.sql'
import m0029 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0029_sign_in_ends.sql'
import m0030 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0030_connectors_through_machines.sql'
import m0031 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0031_service_calls.sql'
import m0032 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0032_permissions_that_end.sql'
import m0033 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0033_temporary_roles_that_overlap.sql'
import m0034 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0034_programs_keep_what_they_did.sql'
import m0035 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0035_stop_says_who.sql'
import m0036 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0036_threads_and_branches.sql'
import m0037 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0037_notes.sql'
import m0038 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0038_everyone_is_an_agent.sql'
import m0039 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0039_default_models.sql'
import m0040 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0040_files.sql'
import m0041 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0041_shelf.sql'
import m0042 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0042_seen_marks.sql'
import m0043 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0043_planned_and_checks.sql'
import m0044 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0044_notifications.sql'
import m0045 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0045_no_contributions.sql'
import m0046 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0046_military_bishop.sql'
import m0047 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0047_accounts_of_wica.sql'
import m0048 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0048_rooms_and_owners.sql'
import m0049 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0049_access.sql'
import m0050 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0050_permissions.sql'
import m0051 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0051_shared_further.sql'
import m0052 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0052_who_asked.sql'
import m0053 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0053_one_access_for_each_giver.sql'
import m0054 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0054_an_answer_for_an_address.sql'
import m0055 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0055_who_is_in_a_channel.sql'
import m0056 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0056_whose_words.sql'
import m0057 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0057_people_find_each_other.sql'
import m0058 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0058_what_ends_for_good.sql'
import m0059 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0059_what_is_spent.sql'
import m0060 from '@workers-intelligence-commons/wica-core/migrations/sqlite/0060_requests_for_accounts.sql'

export const migrations = {
  journal,
  migrations: {
    m0000,
    m0001,
    m0002,
    m0003,
    m0004,
    m0005,
    m0006,
    m0007,
    m0008,
    m0009,
    m0010,
    m0011,
    m0012,
    m0013,
    m0014,
    m0015,
    m0016,
    m0017,
    m0018,
    m0019,
    m0020,
    m0021,
    m0022,
    m0023,
    m0024,
    m0025,
    m0026,
    m0027,
    m0028,
    m0029,
    m0030,
    m0031,
    m0032,
    m0033,
    m0034,
    m0035,
    m0036,
    m0037,
    m0038,
    m0039,
    m0040,
    m0041,
    m0042,
    m0043,
    m0044,
    m0045,
    m0046,
    m0047,
    m0048,
    m0049,
    m0050,
    m0051,
    m0052,
    m0053,
    m0054,
    m0055,
    m0056,
    m0057,
    m0058,
    m0059,
    m0060,
  },
}
