import { SearchIcon } from "lucide-react"
import { useState } from "react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerBody, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { KEYS, type KeyId } from "@/lib/keys"
import { capsOf, isFound } from "@/lib/shortcuts"
import { usePhone } from "@/lib/view"

// Every shortcut, with a search.
export function KeyWindow({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const phone = usePhone()
  return phone ? (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent aria-describedby={undefined}>
        <DrawerTitle className="px-5 pb-2">Shortcuts</DrawerTitle>
        <DrawerBody className="px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <List />
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="top-[12vh] flex max-h-[76vh] translate-y-0 flex-col gap-3 overflow-hidden bg-popover p-0 pt-5 sm:max-w-lg">
        <DialogTitle className="px-5 text-base">Shortcuts</DialogTitle>
        <div className="min-h-0 overflow-y-auto px-5 pb-5">
          <List />
        </div>
      </DialogContent>
    </Dialog>
  )
}

function List() {
  const [q, setQ] = useState("")
  const found = (Object.keys(KEYS) as KeyId[]).filter((id) => isFound(KEYS[id], q))
  const groups = [...new Set(found.map((id) => KEYS[id].group))]
  return (
    <div className="space-y-5">
      <label className="sticky top-0 z-10 block bg-popover pb-1">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground max-md:top-3.5" />
        <Input placeholder="Search shortcuts" aria-label="Search shortcuts" autoComplete="off" className="pl-9 max-md:h-11" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {!found.length && <p className="py-6 text-center text-sm text-muted-foreground">Nothing found.</p>}
      {groups.map((group) => (
        <section key={group} aria-label={group}>
          <h3 className="pb-1 text-xs font-medium text-muted-foreground">{group}</h3>
          <dl>
            {found
              .filter((id) => KEYS[id].group === group)
              .map((id) => (
                <div key={id} data-shortcut={id} className="flex min-h-9 items-center justify-between gap-4 text-sm">
                  <dt>{KEYS[id].text}</dt>
                  <dd className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    {KEYS[id].keys.map((keys, n) => (
                      <span key={keys} className="flex items-center gap-1">
                        {n > 0 && <span className="pr-1">or</span>}
                        {capsOf(keys).map((caps, at) => (
                          <span key={at} className="flex items-center gap-1">
                            {at > 0 && "then"}
                            {caps.map((cap) => (
                              <Kbd key={cap}>{cap}</Kbd>
                            ))}
                          </span>
                        ))}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
