import { useState } from 'react'
import { inApplication } from '../application.ts'
import { useWords } from '../language/i18n.ts'
import { OutLink } from '../Link.tsx'
import { Aside, Row } from '../ui/kit.tsx'

/** Opens the page the person is on in Wica's application, for whoever has it on this computer. */
export function InApplication() {
  const t = useWords()
  const [link] = useState(() =>
    typeof location === 'undefined' ? null : inApplication(location.href),
  )
  if (link === null) return null
  return (
    <Row>
      <Aside>{t('signing:haveApplication')}</Aside>
      <OutLink href={link} alone>
        {t('signing:openInWica')}
      </OutLink>
    </Row>
  )
}
