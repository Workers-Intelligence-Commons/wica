// A demonstration of what is spent and of the banks (ADR 0088, 0089), with invented French content: a
// Wica in memory with a year of invented spending, several keys, a subscription, a price nobody knows,
// an organization, a bank lent by name and one open by a link. The providers are invented, no
// provider is called, and nothing leaves the computer.
//
//   bun run build && PORT=4235 bun scripts/spending-demo.ts     # in apps/web
//
// Its first page has one door for each person. Each comes in at an address of their own, such as
// http://sam.localhost:4235, so several of them stay open side by side in one browser.

import { type Someone } from '../test/e2e/several.ts'
import { spendingScene } from '../test/e2e/spending-scene.ts'

const port = Number(process.env['PORT'] ?? 4235)
let doors: ((request: Request) => Promise<Response | null>) | null = null

const wica = await spendingScene({
  port,
  before: async (request) => (await doors?.(request)) ?? null,
})

const ROLES: Readonly<Partial<Record<Someone, string>>> = {
  ada: 'Un an de dépenses sur quatre clés, un abonnement, un prix inconnu, deux banques, et Sam qui attend du crédit.',
  sam: 'A dépensé tout ce que la banque « Vacances » d’Ada laisse à chacun, et attend dans Trajets : ajoute du crédit chez Ada, et sa réponse arrive.',
  leo: 'Administre l’Atelier du Nord : la clé de l’organisation et ce que chacun y a dépensé.',
  ines: 'Membre de l’Atelier du Nord, avec une limite par mois.',
  mina: 'Une clé, et des dépenses aujourd’hui seulement.',
  joel: 'Trente clés.',
  nour: 'Aucune clé, aucune dépense.',
}
const at = (name: string) => `http://${name}.localhost:${port}`
const page = () => `<!doctype html><html lang="fr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Les dépenses et la banque</title>
<style>
  body { font: 18px/1.5 Georgia, serif; max-width: 44rem; margin: 3rem auto; padding: 0 1rem;
    background: #faf6ee; color: #1c1917 }
  h1 { font: 800 2rem/1.2 system-ui } ul { list-style: none; padding: 0 }
  li { margin: 0 0 .75rem } a { display: block; padding: .75rem 1rem; background: #fff; color: inherit;
    text-decoration: none } a:hover, a:focus { outline: 3px solid #c8102e }
  strong { font: 800 1.1rem system-ui } small { display: block; font-size: 1rem }
</style>
<h1>Les dépenses et la banque</h1>
<p>Chaque porte ouvre Wica comme cette personne, dans un nouvel onglet. Tu peux en garder plusieurs
ouvertes à la fois. Les modèles, les clés et l’argent sont inventés, et rien ne sort de cet
ordinateur. Un message qui demande une réponse « longue » s’écrit lentement : le temps de fermer la
banque pendant ce temps.</p>
<ul>
${Object.entries(ROLES)
  .map(
    ([who, role]) =>
      `<li><a target="_blank" href="${at(who)}/come-in"><strong>${wica.people[who as Someone].name}, @${who}</strong><small>${role}</small></a></li>`,
  )
  .join('\n')}
<li><a target="_blank" href="${at(`invite-${Date.now().toString(36)}`)}/open#${wica.link.token}"><strong>Quelqu’un sans compte</strong><small>Ouvre le lien de la banque « Essais » d’Ada : des Wicamarades à soi, sans compte ni clé. Recharge cette page pour quelqu’un d’autre.</small></a></li>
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
