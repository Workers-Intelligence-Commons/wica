// Whether the room the person is in has a message field, which the way past the lists leads to
// (the wica-interface skill, "Roles"): a Viewer's room has none, and the way leads to its
// conversation instead. The frame holds the answer; a room that has no field says so while it shows.

import { createContext, useContext, useEffect } from 'react'

/** Where the room says whether it has a message field. */
export const MessageFieldContext = createContext<(has: boolean) => void>(() => {})

/** A room says that it has no message field while it shows; every room has one otherwise. */
export function useHasMessageField(has: boolean) {
  const announce = useContext(MessageFieldContext)
  useEffect(() => {
    announce(has)
    return () => announce(true)
  }, [has, announce])
}
