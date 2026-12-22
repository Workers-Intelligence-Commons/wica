// The shore where a crab stands while its agent sleeps or is on a break (ADR 0057): a sky of the
// page's paper, a low sun, strips of sea, then the edge of the sand, each cut by hand, in the inks
// of the current theme. It says nothing, so a screen reader passes it by.

/** The sun, the sea and the sand, each cut by hand, in the inks of the page. */
export function ShoreScene(props: { readonly className?: string }) {
  return (
    <svg
      className={props.className}
      viewBox="0 0 796 124"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <polygon fill="var(--paper)" points="0,0 796,0 796,120 0,120" />
      <polygon fill="var(--red)" points="610,74 618,48 638,32 664,30 686,44 696,66 696,78 610,78" />
      <polygon
        fill="var(--line)"
        points="0,78 150,75 330,79 540,75 796,78 796,118 520,121 260,117 0,120"
      />
      <polygon
        fill="var(--line-strong)"
        points="0,96 120,92 260,97 420,92 600,97 796,93 796,99 600,103 420,98 260,103 120,98 0,102"
      />
      <polygon
        fill="var(--paper-raised)"
        points="0,116 90,110 200,118 330,111 470,119 620,112 796,118 796,124 0,124"
      />
    </svg>
  )
}
