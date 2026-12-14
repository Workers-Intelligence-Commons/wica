// A guest's sidebar: their conversations, and the way to an account. A person's rooms are in
// `shell/RoomList.tsx`. Also the search by the words of a title, which the rail's search uses.

import type { ConversationRow } from '@workers-intelligence-commons/wica-client'
import { useConversations } from '@workers-intelligence-commons/wica-react'
import {
  ConversationItem,
  ConversationList,
  Skeleton,
} from '@workers-intelligence-commons/components'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Link, LinkButton } from '../Link.tsx'
import { pathOf, type Route } from '../navigation.ts'
import { Aside, Empty, WicaMark } from '../ui/kit.tsx'
import { color, space } from '../ui/theme.ts'
import { classes, WebView } from '../ui/web.ts'

/** Whether every word of `search` is in `title`, whatever their case. */
export function matchesTitle(title: string, search: string): boolean {
  const words = search.toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  const text = title.toLocaleLowerCase()
  return words.length > 0 && words.every((word) => text.includes(word))
}

/** An item of the list that changes the page without loading it again. */
function Item(props: { readonly to: Route; readonly title: string; readonly current: boolean }) {
  return (
    <ConversationItem
      title={props.title}
      current={props.current}
      href={pathOf(props.to)}
      link={(p) => (
        <Link to={props.to} classNames={p.className ?? ''} current={p['aria-current'] === 'page'}>
          {p.children}
        </Link>
      )}
    />
  )
}

/** The frame of a sidebar: Wica's mark and a main action, the lists, and the foot. */
export function SidebarFrame(props: {
  readonly action: ReactNode
  readonly children: ReactNode
  readonly foot: ReactNode
}) {
  return (
    <WebView role="navigation" aria-label="Wica" style={[classes('wica-side'), styles.frame]}>
      <View style={styles.head}>
        <Link to={{ page: 'home' }} label="Home">
          <WicaMark height={32} />
        </Link>
        {props.action}
      </View>
      <View style={styles.lists}>{props.children}</View>
      <WebView role="contentinfo" style={styles.foot}>
        {props.foot}
      </WebView>
    </WebView>
  )
}

/** A guest's sidebar: their conversations, all without agent, and the way to an account. */
export function GuestSidebar(props: { readonly route: Route }) {
  const { conversations, isLoading } = useConversations()
  const current = props.route.page === 'conversation' ? props.route.conversationId : null
  return (
    <SidebarFrame
      action={
        <LinkButton
          look="primary"
          to={{ page: 'conversation', conversationId: null }}
          label="New conversation"
        />
      }
      foot={
        <>
          <Aside style={styles.who}>Guest</Aside>
          <LinkButton look="quiet" to={{ page: 'sign-in', error: null }} label="Sign in or join" />
        </>
      }
    >
      {isLoading ? (
        <Skeleton lines={3} label="Loading your conversations" />
      ) : conversations.length === 0 ? (
        <Empty>Your conversations appear here.</Empty>
      ) : (
        <ConversationList label="Your conversations">
          {conversations.map((c: ConversationRow) => (
            <Item
              key={c.id}
              to={{ page: 'conversation', conversationId: c.id }}
              title={c.title || 'Untitled'}
              current={c.id === current}
            />
          ))}
        </ConversationList>
      )}
    </SidebarFrame>
  )
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    minHeight: 0,
    gap: space[3],
    paddingVertical: space[4],
    paddingHorizontal: space[3],
    backgroundColor: color.paper,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  lists: { flexGrow: 1, flexShrink: 1, minHeight: 0, gap: space[3], overflow: 'scroll' },
  foot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[2],
    paddingTop: space[3],
    borderTopWidth: 1,
    borderColor: color.line,
  },
  who: { flexBasis: '100%', paddingHorizontal: space[2] },
})
