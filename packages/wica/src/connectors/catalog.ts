// The catalog of known MCP servers (ADR 0024): the services people connect most, with the address
// of each one's official remote server, so connecting one takes a sign-in and no address. The
// catalog changes with the code and is never written into the database; a Connector made from an
// entry keeps the entry's id to show its name, description and logo.
//
// An entry exists only where the service runs an official remote MCP server, as its own
// documentation states it (read on 2026-12-08):
// - Notion: https://developers.notion.com/docs/get-started-with-mcp
// - GitHub: https://github.com/github/github-mcp-server
// - Linear: https://linear.app/docs/mcp
// - Google Workspace (Gmail, Calendar, Drive, Docs, Sheets, Slides, Chat, Tasks and People):
//   https://developers.google.com/workspace/guides/configure-mcp-servers
// - Context7: https://github.com/upstash/context7
// - Sentry: https://mcp.sentry.dev/
// - Atlassian, for Jira and Confluence: https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/
// - Supabase: https://supabase.com/docs/guides/getting-started/mcp
// - GitLab: https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/
// - Cloudflare: https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/
// - Stripe: https://docs.stripe.com/mcp
// - Hugging Face: https://huggingface.co/mcp, the page its documentation names for the server
// - Postman: https://learning.postman.com/docs/developer/postman-api/postman-mcp-server/postman-mcp-remote-server
// - Asana: https://developers.asana.com/docs/using-asanas-mcp-server
// (the entries added on 2026-12-22 were read that day)
//
// Left out on purpose: Figma, whose page lets only the clients of its own catalog connect and puts
// the others on a waiting list, so no person who runs a Wica can register one; Slack, whose page
// lets only Marketplace and internal apps connect and whose mark Simple Icons no longer holds, so
// that no logo can be copied for it.
//
// The scopes of the registered sign-ins are the ones each service's page names for its server's
// tools; GitHub's page names the scopes its tools ask for, of which Wica asks the ones for
// repositories, organizations, projects, notifications and gists.
//
// The logos are the single-path marks of Simple Icons 16.27.1 (https://simpleicons.org), which
// are in the public domain (CC0 1.0), on a 24 by 24 grid, with each brand's colour. Context7 has no
// mark there, so its entry shows the mark of Upstash, which makes it; Google People shows Google's.

/**
 * How a person signs in to a server:
 * - `oauth`: the sign-in of the MCP specification, where Wica registers itself with the server's
 *   authorization server, so it works with no setup;
 * - `key`: a key or token the person creates on the service and pastes, which Wica sends as a
 *   bearer token;
 * - `registered-oauth`: an OAuth sign-in through a client registered with the service beforehand,
 *   because its authorization server does not let Wica register itself. The client comes from the
 *   server's settings (ADR 0064): where it is not set, the service does not offer this sign-in.
 */
export type SignInMethod = 'oauth' | 'key' | 'registered-oauth'

/**
 * The authorization server of a `registered-oauth` sign-in, where Wica signs in with the
 * authorization code and PKCE, through the client the server's settings hold for the vendor.
 */
export type RegisteredOAuth = {
  readonly authorizationUrl: string
  readonly tokenUrl: string
  readonly scopes: readonly string[]
  /** Other parameters of the authorization request, such as Google's for a refresh token. */
  readonly params?: Readonly<Record<string, string>>
  /**
   * Whose client signs in: the key of `connectorClientsSetting`, one per vendor, shared by every
   * service of a suite (ADR 0062, 0064).
   */
  readonly vendor: string
}

/** A service's mark: one SVG path on a 24 by 24 grid, and its colour as `#rrggbb`. */
export type CatalogLogo = { readonly path: string; readonly color: string }

export type CatalogEntry = {
  /** Names the entry, and is the default name of a Connector made from it. */
  readonly id: string
  readonly name: string
  /** What the server lets an agent do, in a sentence a person reads. */
  readonly description: string
  /** The official remote server, over the Streamable HTTP transport. */
  readonly url: string
  /** The sign-in methods the server accepts, the one a person should pick first. */
  readonly signIn: readonly SignInMethod[]
  readonly logo: CatalogLogo
  /** The service's page about its MCP server. */
  readonly documentation: string
  /** Present when `signIn` holds `registered-oauth`. */
  readonly registered?: RegisteredOAuth
}

/**
 * Several services of one vendor that share one sign-in (ADR 0062). Connecting the suite makes a
 * Connector of each service, which stays a Connector of its own.
 */
export type CatalogSuite = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly logo: CatalogLogo
  readonly documentation: string
  /** The ids of its entries, which all share one vendor. */
  readonly services: readonly string[]
}

const GOOGLE_DOCUMENTATION = 'https://developers.google.com/workspace/guides/configure-mcp-servers'

/** Google's authorization server, which gives a refresh token to an offline request only. */
const google = (scopes: readonly string[]): RegisteredOAuth => ({
  authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  scopes: scopes.map((scope) => `https://www.googleapis.com/auth/${scope}`),
  params: { access_type: 'offline', prompt: 'consent' },
  vendor: 'google',
})

export const CONNECTOR_CATALOG: readonly CatalogEntry[] = [
  {
    id: 'notion',
    name: 'Notion',
    description: 'Search, read and write the pages and databases of a Notion workspace.',
    url: 'https://mcp.notion.com/mcp',
    // Business and Enterprise workspaces can also create MCP tokens, sent as bearer tokens.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#000000',
      path: 'M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z',
    },
    documentation: 'https://developers.notion.com/docs/get-started-with-mcp',
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Work with repositories, issues and pull requests on GitHub.',
    url: 'https://api.githubcopilot.com/mcp/',
    // GitHub's OAuth needs an app registered with GitHub; a personal access token works anywhere.
    signIn: ['key', 'registered-oauth'],
    logo: {
      color: '#181717',
      path: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
    },
    documentation: 'https://github.com/github/github-mcp-server',
    registered: {
      authorizationUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      scopes: ['repo', 'read:org', 'read:project', 'notifications', 'gist'],
      vendor: 'github',
    },
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Find, create and update issues, projects and comments in Linear.',
    url: 'https://mcp.linear.app/mcp',
    // Linear also takes its API keys as bearer tokens.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#5E6AD2',
      path: 'M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z',
    },
    documentation: 'https://linear.app/docs/mcp',
  },
  {
    id: 'google-drive',
    name: 'Google Drive',
    description: 'Search, read and organize the files of a Google Drive.',
    url: 'https://drivemcp.googleapis.com/mcp/v1',
    // Google's authorization server has no dynamic registration: it needs a registered client.
    signIn: ['registered-oauth'],
    logo: {
      color: '#4285F4',
      path: 'M12.01 1.485c-2.082 0-3.754.02-3.743.047.01.02 1.708 3.001 3.774 6.62l3.76 6.574h3.76c2.081 0 3.753-.02 3.742-.047-.005-.02-1.708-3.001-3.775-6.62l-3.76-6.574zm-4.76 1.73a789.828 789.861 0 0 0-3.63 6.319L0 15.868l1.89 3.298 1.885 3.297 3.62-6.335 3.618-6.33-1.88-3.287C8.1 4.704 7.255 3.22 7.25 3.214zm2.259 12.653-.203.348c-.114.198-.96 1.672-1.88 3.287a423.93 423.948 0 0 1-1.698 2.97c-.01.026 3.24.042 7.222.042h7.244l1.796-3.157c.992-1.734 1.85-3.23 1.906-3.323l.104-.167h-7.249z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['drive.readonly', 'drive.file']),
  },
  {
    id: 'gmail',
    name: 'Gmail',
    description: 'Search, read, draft and label the emails of a Gmail account.',
    url: 'https://gmailmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#EA4335',
      path: 'M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['gmail.readonly', 'gmail.compose', 'gmail.modify']),
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    description: 'Read, create and answer the events of a Google Calendar.',
    url: 'https://calendarmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#4285F4',
      path: 'M18.316 5.684H24v12.632h-5.684V5.684zM5.684 24h12.632v-5.684H5.684V24zM18.316 5.684V0H1.895A1.894 1.894 0 0 0 0 1.895v16.421h5.684V5.684h12.632zm-7.207 6.25v-.065c.272-.144.5-.349.687-.617s.279-.595.279-.982c0-.379-.099-.72-.3-1.025a2.05 2.05 0 0 0-.832-.714 2.703 2.703 0 0 0-1.197-.257c-.6 0-1.094.156-1.481.467-.386.311-.65.671-.793 1.078l1.085.452c.086-.249.224-.461.413-.633.189-.172.445-.257.767-.257.33 0 .602.088.816.264a.86.86 0 0 1 .322.703c0 .33-.12.589-.36.778-.24.19-.535.284-.886.284h-.567v1.085h.633c.407 0 .748.109 1.02.327.272.218.407.499.407.843 0 .336-.129.614-.387.832s-.565.327-.924.327c-.351 0-.651-.103-.897-.311-.248-.208-.422-.502-.521-.881l-1.096.452c.178.616.505 1.082.977 1.401.472.319.984.478 1.538.477a2.84 2.84 0 0 0 1.293-.291c.382-.193.684-.458.902-.794.218-.336.327-.72.327-1.149 0-.429-.115-.797-.344-1.105a2.067 2.067 0 0 0-.881-.689zm2.093-1.931l.602.913L15 10.045v5.744h1.187V8.446h-.827l-2.158 1.557zM22.105 0h-3.289v5.184H24V1.895A1.894 1.894 0 0 0 22.105 0zm-3.289 23.5l4.684-4.684h-4.684V23.5zM0 22.105C0 23.152.848 24 1.895 24h3.289v-5.184H0v3.289z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google([
      'calendar.calendarlist.readonly',
      'calendar.events.freebusy',
      'calendar.events.readonly',
      'calendar.events',
    ]),
  },
  {
    id: 'google-docs',
    name: 'Google Docs',
    description: 'Read, write and edit the documents of a Google Docs account.',
    url: 'https://docsmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#4285F4',
      path: 'M14.727 6.727H14V0H4.91c-.905 0-1.637.732-1.637 1.636v20.728c0 .904.732 1.636 1.636 1.636h14.182c.904 0 1.636-.732 1.636-1.636V6.727h-6zm-.545 10.455H7.09v-1.364h7.09v1.364zm2.727-3.273H7.091v-1.364h9.818v1.364zm0-3.273H7.091V9.273h9.818v1.363zM14.727 6h6l-6-6v6z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['drive.readonly', 'drive.file', 'documents.readonly', 'documents']),
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets',
    description: 'Read and fill the spreadsheets of a Google Sheets account.',
    url: 'https://sheetsmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#34A853',
      path: 'M11.318 12.545H7.91v-1.909h3.41v1.91zM14.728 0v6h6l-6-6zm1.363 10.636h-3.41v1.91h3.41v-1.91zm0 3.273h-3.41v1.91h3.41v-1.91zM20.727 6.5v15.864c0 .904-.732 1.636-1.636 1.636H4.909a1.636 1.636 0 0 1-1.636-1.636V1.636C3.273.732 4.005 0 4.909 0h9.318v6.5h6.5zm-3.273 2.773H6.545v7.909h10.91v-7.91zm-6.136 4.636H7.91v1.91h3.41v-1.91z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['drive.readonly', 'drive.file', 'spreadsheets.readonly', 'spreadsheets']),
  },
  {
    id: 'google-slides',
    name: 'Google Slides',
    description: 'Read and edit the presentations of a Google Slides account.',
    url: 'https://slidesmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#FBBC04',
      path: 'M16.09 15.273H7.91v-4.637h8.18v4.637zm1.728-8.523h2.91v15.614c0 .904-.733 1.636-1.637 1.636H4.909a1.636 1.636 0 0 1-1.636-1.636V1.636C3.273.732 4.005 0 4.909 0h9.068v6.75h3.841zm-.363 2.523H6.545v7.363h10.91V9.273zm-2.728-5.979V6h6.001l-6-6v3.294z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['drive.readonly', 'drive.file', 'presentations.readonly', 'presentations']),
  },
  {
    id: 'google-chat',
    name: 'Google Chat',
    description: 'Read and write the messages of the spaces of a Google Chat account.',
    url: 'https://chatmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#34A853',
      path: 'M1.637 0C.733 0 0 .733 0 1.637v16.5c0 .904.733 1.636 1.637 1.636h3.955v3.323c0 .804.97 1.207 1.539.638l3.963-3.96h11.27c.903 0 1.636-.733 1.636-1.637V5.592L18.408 0Zm3.955 5.592h12.816v8.59H8.455l-2.863 2.863Z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google([
      'chat.spaces.readonly',
      'chat.memberships.readonly',
      'chat.messages.readonly',
      'chat.messages.create',
      'chat.users.readstate',
      'chat.users.spacesettings',
      'chat.memberships',
      'chat.messages.reactions.create',
      'chat.spaces.create',
    ]),
  },
  {
    id: 'google-tasks',
    name: 'Google Tasks',
    description: 'Read, add and tick off the tasks of a Google Tasks account.',
    url: 'https://tasksmcp.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#2684FC',
      path: 'M11.383.617C5.097.617 0 5.714 0 12c0 6.286 5.097 11.383 11.383 11.383 6.286 0 11.38-5.097 11.38-11.383a11.34 11.34 0 0 0-.878-4.389l-3.203 3.203c.062.387.1.782.1 1.186a7.398 7.398 0 1 1-7.4-7.398c1.499 0 2.889.448 4.054 1.214l2.857-2.857a11.325 11.325 0 0 0-6.91-2.342zm9.674.756c-.292 0-.583.112-.805.334-2.97 2.965-5.934 5.934-8.9 8.902L9.596 8.854a1.139 1.139 0 0 0-1.61 0l-1.775 1.773a1.139 1.139 0 0 0 0 1.61l4.166 4.163a1.421 1.421 0 0 0 2.012 0L23.666 5.121a1.136 1.136 0 0 0 0-1.61l-1.805-1.804a1.136 1.136 0 0 0-.804-.334z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['tasks.readonly', 'tasks']),
  },
  {
    id: 'google-people',
    name: 'Google People',
    description: 'Look up the contacts and the colleagues of a Google account.',
    url: 'https://people.googleapis.com/mcp/v1',
    signIn: ['registered-oauth'],
    logo: {
      color: '#4285F4',
      path: 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    registered: google(['directory.readonly', 'userinfo.profile', 'contacts.readonly']),
  },
  {
    id: 'context7',
    name: 'Context7',
    description: 'Look up the up-to-date documentation and code examples of programming libraries.',
    url: 'https://mcp.context7.com/mcp',
    // Its page has the key go in a bearer header; a key made on Context7's site lifts the limits.
    signIn: ['key'],
    logo: {
      color: '#00E9A3',
      path: 'M13.8027 0C11.193 0 8.583.9952 6.5918 2.9863c-3.9823 3.9823-3.9823 10.4396 0 14.4219 1.9911 1.9911 5.2198 1.9911 7.211 0 1.991-1.9911 1.991-5.2198 0-7.211L12 12c.9956.9956.9956 2.6098 0 3.6055-.9956.9955-2.6099.9955-3.6055 0-2.9866-2.9868-2.9866-7.8297 0-10.8164 2.9868-2.9868 7.8297-2.9868 10.8164 0l1.8028-1.8028C19.0225.9952 16.4125 0 13.8027 0zM12 12c-.9956-.9956-.9956-2.6098 0-3.6055.9956-.9955 2.6098-.9955 3.6055 0 2.9867 2.9868 2.9867 7.8297 0 10.8164-2.9867 2.9868-7.8297 2.9868-10.8164 0l-1.8028 1.8028c3.9823 3.9822 10.4396 3.9822 14.4219 0 3.9823-3.9824 3.9823-10.4396 0-14.4219-.9956-.9956-2.3006-1.4922-3.6055-1.4922-1.3048 0-2.6099.4966-3.6054 1.4922-1.9912 1.9912-1.9912 5.2198 0 7.211z',
    },
    documentation: 'https://github.com/upstash/context7',
  },
  {
    id: 'sentry',
    name: 'Sentry',
    description: 'Find the errors, issues and traces of Sentry projects, and look into what broke.',
    url: 'https://mcp.sentry.dev/mcp',
    signIn: ['oauth'],
    logo: {
      color: '#362D59',
      path: 'M13.91 2.505c-.873-1.448-2.972-1.448-3.844 0L6.904 7.92a15.478 15.478 0 0 1 8.53 12.811h-2.221A13.301 13.301 0 0 0 5.784 9.814l-2.926 5.06a7.65 7.65 0 0 1 4.435 5.848H2.194a.365.365 0 0 1-.298-.534l1.413-2.402a5.16 5.16 0 0 0-1.614-.913L.296 19.275a2.182 2.182 0 0 0 .812 2.999 2.24 2.24 0 0 0 1.086.288h6.983a9.322 9.322 0 0 0-3.845-8.318l1.11-1.922a11.47 11.47 0 0 1 4.95 10.24h5.915a17.242 17.242 0 0 0-7.885-15.28l2.244-3.845a.37.37 0 0 1 .504-.13c.255.14 9.75 16.708 9.928 16.9a.365.365 0 0 1-.327.543h-2.287c.029.612.029 1.223 0 1.831h2.297a2.206 2.206 0 0 0 1.922-3.31z',
    },
    documentation: 'https://mcp.sentry.dev/',
  },
  {
    id: 'atlassian',
    name: 'Atlassian',
    description: 'Search, read and update the issues of Jira and the pages of Confluence.',
    url: 'https://mcp.atlassian.com/v2/mcp',
    signIn: ['oauth'],
    logo: {
      color: '#0052CC',
      path: 'M7.12 11.084a.683.683 0 00-1.16.126L.075 22.974a.703.703 0 00.63 1.018h8.19a.678.678 0 00.63-.39c1.767-3.65.696-9.203-2.406-12.52zM11.434.386a15.515 15.515 0 00-.906 15.317l3.95 7.9a.703.703 0 00.628.388h8.19a.703.703 0 00.63-1.017L12.63.38a.664.664 0 00-1.196.006z',
    },
    documentation:
      'https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/',
  },
  {
    id: 'supabase',
    name: 'Supabase',
    description: 'Manage the projects, databases and SQL of a Supabase organization.',
    url: 'https://mcp.supabase.com/mcp',
    // A personal access token also works, as a bearer token.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#3FCF8E',
      path: 'M11.9 1.036c-.015-.986-1.26-1.41-1.874-.637L.764 12.05C-.33 13.427.65 15.455 2.409 15.455h9.579l.113 7.51c.014.985 1.259 1.408 1.873.636l9.262-11.653c1.093-1.375.113-3.403-1.645-3.403h-9.642z',
    },
    documentation: 'https://supabase.com/docs/guides/getting-started/mcp',
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    description: 'Work with the issues, merge requests and pipelines of a GitLab project.',
    url: 'https://gitlab.com/api/v4/mcp',
    // A fine-grained personal access token also works, as a bearer token.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#FC6D26',
      path: 'm23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z',
    },
    documentation: 'https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    description: 'Manage a Cloudflare account: Workers, DNS, storage and the rest of its API.',
    url: 'https://mcp.cloudflare.com/mcp',
    // An API token also works, as a bearer token.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#F38020',
      path: 'M16.5088 16.8447c.1475-.5068.0908-.9707-.1553-1.3154-.2246-.3164-.6045-.499-1.0615-.5205l-8.6592-.1123a.1559.1559 0 0 1-.1333-.0713c-.0283-.042-.0351-.0986-.021-.1553.0278-.084.1123-.1484.2036-.1562l8.7359-.1123c1.0351-.0489 2.1601-.8868 2.5537-1.9136l.499-1.3013c.0215-.0561.0293-.1128.0147-.168-.5625-2.5463-2.835-4.4453-5.5499-4.4453-2.5039 0-4.6284 1.6177-5.3876 3.8614-.4927-.3658-1.1187-.5625-1.794-.499-1.2026.119-2.1665 1.083-2.2861 2.2856-.0283.31-.0069.6128.0635.894C1.5683 13.171 0 14.7754 0 16.752c0 .1748.0142.3515.0352.5273.0141.083.0844.1475.1689.1475h15.9814c.0909 0 .1758-.0645.2032-.1553l.12-.4268zm2.7568-5.5634c-.0771 0-.1611 0-.2383.0112-.0566 0-.1054.0415-.127.0976l-.3378 1.1744c-.1475.5068-.0918.9707.1543 1.3164.2256.3164.6055.498 1.0625.5195l1.8437.1133c.0557 0 .1055.0263.1329.0703.0283.043.0351.1074.0214.1562-.0283.084-.1132.1485-.204.1553l-1.921.1123c-1.041.0488-2.1582.8867-2.5527 1.914l-.1406.3585c-.0283.0713.0215.1416.0986.1416h6.5977c.0771 0 .1474-.0489.169-.126.1122-.4082.1757-.837.1757-1.2803 0-2.6025-2.125-4.727-4.7344-4.727',
    },
    documentation:
      'https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    description:
      'Look up and manage the payments, customers and subscriptions of a Stripe account.',
    url: 'https://mcp.stripe.com',
    // An agent API key, which Stripe's page names, goes as a bearer token.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#635BFF',
      path: 'M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z',
    },
    documentation: 'https://docs.stripe.com/mcp',
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    description: 'Search the models, datasets, papers and Spaces of Hugging Face.',
    url: 'https://huggingface.co/mcp',
    // A token made on Hugging Face also works, as a bearer token.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#FFD21E',
      path: 'M12.025 1.13c-5.77 0-10.449 4.647-10.449 10.378 0 1.112.178 2.181.503 3.185.064-.222.203-.444.416-.577a.96.96 0 0 1 .524-.15c.293 0 .584.124.84.284.278.173.48.408.71.694.226.282.458.611.684.951v-.014c.017-.324.106-.622.264-.874s.403-.487.762-.543c.3-.047.596.06.787.203s.31.313.4.467c.15.257.212.468.233.542.01.026.653 1.552 1.657 2.54.616.605 1.01 1.223 1.082 1.912.055.537-.096 1.059-.38 1.572.637.121 1.294.187 1.967.187.657 0 1.298-.063 1.921-.178-.287-.517-.44-1.041-.384-1.581.07-.69.465-1.307 1.081-1.913 1.004-.987 1.647-2.513 1.657-2.539.021-.074.083-.285.233-.542.09-.154.208-.323.4-.467a1.08 1.08 0 0 1 .787-.203c.359.056.604.29.762.543s.247.55.265.874v.015c.225-.34.457-.67.683-.952.23-.286.432-.52.71-.694.257-.16.547-.284.84-.285a.97.97 0 0 1 .524.151c.228.143.373.388.43.625l.006.04a10.3 10.3 0 0 0 .534-3.273c0-5.731-4.678-10.378-10.449-10.378M8.327 6.583a1.5 1.5 0 0 1 .713.174 1.487 1.487 0 0 1 .617 2.013c-.183.343-.762-.214-1.102-.094-.38.134-.532.914-.917.71a1.487 1.487 0 0 1 .69-2.803m7.486 0a1.487 1.487 0 0 1 .689 2.803c-.385.204-.536-.576-.916-.71-.34-.12-.92.437-1.103.094a1.487 1.487 0 0 1 .617-2.013 1.5 1.5 0 0 1 .713-.174m-10.68 1.55a.96.96 0 1 1 0 1.921.96.96 0 0 1 0-1.92m13.838 0a.96.96 0 1 1 0 1.92.96.96 0 0 1 0-1.92M8.489 11.458c.588.01 1.965 1.157 3.572 1.164 1.607-.007 2.984-1.155 3.572-1.164.196-.003.305.12.305.454 0 .886-.424 2.328-1.563 3.202-.22-.756-1.396-1.366-1.63-1.32q-.011.001-.02.006l-.044.026-.01.008-.03.024q-.018.017-.035.036l-.032.04a1 1 0 0 0-.058.09l-.014.025q-.049.088-.11.19a1 1 0 0 1-.083.116 1.2 1.2 0 0 1-.173.18q-.035.029-.075.058a1.3 1.3 0 0 1-.251-.243 1 1 0 0 1-.076-.107c-.124-.193-.177-.363-.337-.444-.034-.016-.104-.008-.2.022q-.094.03-.216.087-.06.028-.125.063l-.13.074q-.067.04-.136.086a3 3 0 0 0-.135.096 3 3 0 0 0-.26.219 2 2 0 0 0-.12.121 2 2 0 0 0-.106.128l-.002.002a2 2 0 0 0-.09.132l-.001.001a1.2 1.2 0 0 0-.105.212q-.013.036-.024.073c-1.139-.875-1.563-2.317-1.563-3.203 0-.334.109-.457.305-.454m.836 10.354c.824-1.19.766-2.082-.365-3.194-1.13-1.112-1.789-2.738-1.789-2.738s-.246-.945-.806-.858-.97 1.499.202 2.362c1.173.864-.233 1.45-.685.64-.45-.812-1.683-2.896-2.322-3.295s-1.089-.175-.938.647 2.822 2.813 2.562 3.244-1.176-.506-1.176-.506-2.866-2.567-3.49-1.898.473 1.23 2.037 2.16c1.564.932 1.686 1.178 1.464 1.53s-3.675-2.511-4-1.297c-.323 1.214 3.524 1.567 3.287 2.405-.238.839-2.71-1.587-3.216-.642-.506.946 3.49 2.056 3.522 2.064 1.29.33 4.568 1.028 5.713-.624m5.349 0c-.824-1.19-.766-2.082.365-3.194 1.13-1.112 1.789-2.738 1.789-2.738s.246-.945.806-.858.97 1.499-.202 2.362c-1.173.864.233 1.45.685.64.451-.812 1.683-2.896 2.322-3.295s1.089-.175.938.647-2.822 2.813-2.562 3.244 1.176-.506 1.176-.506 2.866-2.567 3.49-1.898-.473 1.23-2.037 2.16c-1.564.932-1.686 1.178-1.464 1.53s3.675-2.511 4-1.297c.323 1.214-3.524 1.567-3.287 2.405.238.839 2.71-1.587 3.216-.642.506.946-3.49 2.056-3.522 2.064-1.29.33-4.568 1.028-5.713-.624',
    },
    documentation: 'https://huggingface.co/mcp',
  },
  {
    id: 'postman',
    name: 'Postman',
    description: 'Work with the collections and APIs of a Postman workspace.',
    url: 'https://mcp.postman.com/mcp',
    // The US server; the EU one takes only a key.
    signIn: ['oauth', 'key'],
    logo: {
      color: '#FF6C37',
      path: 'M13.527.099C6.955-.744.942 3.9.099 10.473c-.843 6.572 3.8 12.584 10.373 13.428 6.573.843 12.587-3.801 13.428-10.374C24.744 6.955 20.101.943 13.527.099zm2.471 7.485a.855.855 0 0 0-.593.25l-4.453 4.453-.307-.307-.643-.643c4.389-4.376 5.18-4.418 5.996-3.753zm-4.863 4.861l4.44-4.44a.62.62 0 1 1 .847.903l-4.699 4.125-.588-.588zm.33.694l-1.1.238a.06.06 0 0 1-.067-.032.06.06 0 0 1 .01-.073l.645-.645.512.512zm-2.803-.459l1.172-1.172.879.878-1.979.426a.074.074 0 0 1-.085-.039.072.072 0 0 1 .013-.093zm-3.646 6.058a.076.076 0 0 1-.069-.083.077.077 0 0 1 .022-.046h.002l.946-.946 1.222 1.222-2.123-.147zm2.425-1.256a.228.228 0 0 0-.117.256l.203.865a.125.125 0 0 1-.211.117h-.003l-.934-.934-.294-.295 3.762-3.758 1.82-.393.874.874c-1.255 1.102-2.971 2.201-5.1 3.268zm5.279-3.428h-.002l-.839-.839 4.699-4.125a.952.952 0 0 0 .119-.127c-.148 1.345-2.029 3.245-3.977 5.091zm3.657-6.46l-.003-.002a1.822 1.822 0 0 1 2.459-2.684l-1.61 1.613a.119.119 0 0 0 0 .169l1.247 1.247a1.817 1.817 0 0 1-2.093-.343zm2.578 0a1.714 1.714 0 0 1-.271.218h-.001l-1.207-1.207 1.533-1.533c.661.72.637 1.832-.054 2.522zM18.855 6.05a.143.143 0 0 0-.053.157.416.416 0 0 1-.053.45.14.14 0 0 0 .023.197.141.141 0 0 0 .084.03.14.14 0 0 0 .106-.05.691.691 0 0 0 .087-.751.138.138 0 0 0-.194-.033z',
    },
    documentation:
      'https://learning.postman.com/docs/developer/postman-api/postman-mcp-server/postman-mcp-remote-server',
  },
  {
    id: 'asana',
    name: 'Asana',
    description: 'Find, create and update the tasks and projects of an Asana workspace.',
    url: 'https://mcp.asana.com/v2/mcp',
    // Asana has no dynamic registration: its page has the person make an MCP app in its developer console.
    signIn: ['registered-oauth'],
    logo: {
      color: '#F06A6A',
      path: 'M18.78 12.653c-2.882 0-5.22 2.336-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.34 5.22-5.22-2.336-5.22-5.22-5.22zm-13.56 0c-2.88 0-5.22 2.337-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.338 5.22-5.22-2.336-5.22-5.22-5.22zm12-6.525c0 2.883-2.337 5.22-5.22 5.22-2.882 0-5.22-2.337-5.22-5.22 0-2.88 2.338-5.22 5.22-5.22 2.883 0 5.22 2.34 5.22 5.22z',
    },
    documentation: 'https://developers.asana.com/docs/using-asanas-mcp-server',
    registered: {
      authorizationUrl: 'https://app.asana.com/-/oauth_authorize',
      tokenUrl: 'https://app.asana.com/-/oauth_token',
      // An Asana MCP app takes no scope of its own, and asking for one is refused.
      scopes: ['default'],
      vendor: 'asana',
    },
  },
]

/** The suites of the catalog (ADR 0062). */
export const CONNECTOR_SUITES: readonly CatalogSuite[] = [
  {
    id: 'google-workspace',
    name: 'Google Workspace',
    description:
      'Connect Gmail, Calendar, Drive, Docs, Sheets, Slides, Chat, Tasks and People with one sign-in.',
    logo: {
      color: '#4285F4',
      path: 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z',
    },
    documentation: GOOGLE_DOCUMENTATION,
    services: [
      'gmail',
      'google-calendar',
      'google-drive',
      'google-docs',
      'google-sheets',
      'google-slides',
      'google-chat',
      'google-tasks',
      'google-people',
    ],
  },
]

/**
 * The clients the server's settings hold, by vendor (ADR 0064): the identifier and the secret that
 * the vendor issued when someone registered Wica with it.
 */
export type ConnectorClients = Readonly<Record<string, { clientId: string; clientSecret: string }>>

/** The vendors whose services need a client, in catalog order. */
export const CLIENT_VENDORS: readonly string[] = [
  ...new Set(
    CONNECTOR_CATALOG.flatMap((entry) => (entry.registered ? [entry.registered.vendor] : [])),
  ),
]

/**
 * The sign-in methods of `entry` that work on a Wica holding `clients`: `registered-oauth` only
 * where the client of its vendor is set (ADR 0064).
 */
export const methodsHere = (
  entry: CatalogEntry,
  clients: ConnectorClients,
): readonly SignInMethod[] =>
  entry.signIn.filter(
    (method) =>
      method !== 'registered-oauth' ||
      (entry.registered !== undefined && clients[entry.registered.vendor] !== undefined),
  )

/** Whether the catalog shows the entry here: one of its sign-ins works. */
export const connectable = (entry: CatalogEntry, clients: ConnectorClients): boolean =>
  methodsHere(entry, clients).length > 0

/** The entry of `id`, or `undefined` when the catalog has none. */
export const catalogEntry = (id: string): CatalogEntry | undefined =>
  CONNECTOR_CATALOG.find((entry) => entry.id === id)

/** The suite of `id`, or `undefined` when the catalog has none. */
export const catalogSuite = (id: string): CatalogSuite | undefined =>
  CONNECTOR_SUITES.find((suite) => suite.id === id)

/** The suite that holds the service `id`, if one does. */
export const suiteOf = (id: string): CatalogSuite | undefined =>
  CONNECTOR_SUITES.find((suite) => suite.services.includes(id))

/** The entries of a suite, in the suite's order. */
export const suiteEntries = (suite: CatalogSuite): readonly CatalogEntry[] =>
  suite.services.flatMap((id) => catalogEntry(id) ?? [])

/** Every scope the services of a suite ask for, each once: what one sign-in asks. */
export const suiteScopes = (suite: CatalogSuite): readonly string[] => [
  ...new Set(suiteEntries(suite).flatMap((entry) => entry.registered?.scopes ?? [])),
]

/** Whether the catalog shows the suite here: the client of its vendor is set. */
export const suiteHere = (suite: CatalogSuite, clients: ConnectorClients): boolean =>
  suiteEntries(suite).every((entry) => connectable(entry, clients))

/** Whether an account of the entry signs in with OAuth through its registered client. */
export const signsInRegistered = (
  entry: CatalogEntry | undefined,
): entry is CatalogEntry & { readonly registered: RegisteredOAuth } =>
  entry !== undefined && !entry.signIn.includes('oauth') && entry.registered !== undefined
