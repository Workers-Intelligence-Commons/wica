#!/bin/sh
# Runs workerd in place of this script, and ends it once the program that asked for it is gone,
# even killed at once, which leaves that program no moment to end it itself.
parent=$PPID
(
  while kill -0 "$parent" && kill -0 "$$"; do sleep 1; done
  kill -KILL "$$"
) <&- >/dev/null 2>&1 3>&- &
exec "$WICA_TEST_WORKERD" "$@"
