import { Drawer } from 'vaul'
import type { ReactNode } from 'react'

/** Mobile bottom drawer (Vaul), code-split so desktop clients never download Vaul/Radix. */
export default function MobileDrawer({ title, onClose, children, hideTitle = false, cancel = false }: { title: string; onClose: () => void; children: ReactNode; hideTitle?: boolean; cancel?: boolean }) {
  return (
    <Drawer.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Drawer.Portal>
        <Drawer.Overlay className="sheet-bg" />
        <Drawer.Content className="sheet" aria-describedby={undefined}>
          <Drawer.Handle className="grab" />
          {/* the drawer itself takes drags (to close it): a long form scrolls in its own box */}
          <div className="sheet-scroll">
            {cancel ? <div className="cancel-head"><button type="button" className="link" onClick={onClose}>Cancel</button><Drawer.Title asChild><h3>{title}</h3></Drawer.Title></div>
              : <Drawer.Title asChild><h3 className={hideTitle ? 'sr-only' : undefined}>{title}</h3></Drawer.Title>}
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
