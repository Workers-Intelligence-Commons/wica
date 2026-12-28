// A demonstration of Wica with several people (ADR 0085, 0086, 0087), with invented French content: a
// Wica in memory where Ada and seven others share Wicamarades and two channels, and where a link is
// open. The demonstration model answers with words written in advance, no provider is called, and
// nothing leaves the computer.
//
//   bun run build && PORT=4234 bun scripts/ensemble-demo.ts     # in apps/web
//
// Its first page has one door for each person. Each comes in at an address of their own, such as
// http://sam.localhost:4234, so several of them stay open side by side in one browser.

import { type Someone, startSeveral } from '../test/e2e/several.ts'

const port = Number(process.env['PORT'] ?? 4234)
let doors: ((request: Request) => Promise<Response | null>) | null = null

const wica = await startSeveral({
  port,
  before: async (request) => (await doors?.(request)) ?? null,
})

const ROLES: Readonly<Record<string, string>> = {
  ada: 'Son accueil a une demande de contact et un Wicamarade qu’on vient de lui partager.',
  sam: 'Semainier attend son accord, demandé par Ada dans « Lisbonne en mai ».',
  mina: 'Gère « Lisbonne en mai » avec Ada, et n’a que la lecture de Voyages.',
  leo: 'Gère « Fête des voisins » avec Ada, où est sa Fanfare.',
  ines: 'Utilise Voisinage et parle dans « Fête des voisins ».',
  joel: 'Parle dans « Fête des voisins ».',
  samira: 'Parle dans « Fête des voisins ».',
  nour: 'N’a rien reçu de personne et a demandé Ada en contact.',
}
const at = (name: string) => `http://${name}.localhost:${port}`
const page = () => `<!doctype html><html lang="fr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Wica à plusieurs</title>
<style>
  body { font: 18px/1.5 Georgia, serif; max-width: 44rem; margin: 3rem auto; padding: 0 1rem;
    background: #faf6ee; color: #1c1917 }
  h1 { font: 800 2rem/1.2 system-ui } ul { list-style: none; padding: 0 }
  li { margin: 0 0 .75rem } a { display: block; padding: .75rem 1rem; background: #fff; color: inherit;
    text-decoration: none } a:hover, a:focus { outline: 3px solid #c8102e }
  strong { font: 800 1.1rem system-ui } small { display: block; font-size: 1rem }
</style>
<h1>Wica à plusieurs</h1>
<p>Chaque porte ouvre Wica comme cette personne, dans un nouvel onglet. Tu peux en garder plusieurs
ouvertes à la fois. Tout est inventé et rien ne sort de cet ordinateur.</p>
<ul>
${Object.values(wica.people)
  .map(
    ({ username, name }) =>
      `<li><a target="_blank" href="${at(username)}/come-in"><strong>${name}, @${username}</strong><small>${ROLES[username] ?? ''}</small></a></li>`,
  )
  .join('\n')}
<li><a target="_blank" href="${at(`invite-${Date.now().toString(36)}`)}/open#${wica.open?.token}"><strong>Quelqu’un sans compte</strong><small>Ouvre le lien de Voyages, comme si Ada le lui avait envoyé. On peut s’y faire un compte, avec n’importe quelle adresse : rien n’est envoyé. Recharge cette page pour quelqu’un d’autre.</small></a></li>
</ul></html>`

doors = async (request) => {
  const { hostname, pathname } = new URL(request.url)
  const username = hostname.replace(/\.localhost$/u, '')
  if (pathname === '/' && (hostname === 'localhost' || hostname === '127.0.0.1'))
    return new Response(page(), { headers: { 'content-type': 'text/html; charset=utf-8' } })
  // Accounts are made on invitation, and here everyone who asks for one is invited.
  if (pathname === '/auth/wica/password/create') {
    const { email } = (await request.clone().json()) as { readonly email?: string }
    if (email) await wica.auth.signUp.invite({ email, invitedBy: null, invitedAt: new Date() })
    return null
  }
  const person = wica.people[username as Someone]
  if (pathname !== '/come-in' || person === undefined) return null
  return new Response(null, {
    status: 303,
    headers: { location: '/', 'set-cookie': await wica.session(person.id, request.url) },
  })
}
console.log(`READY http://localhost:${port}`)
