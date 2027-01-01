import * as Lightbox from "@ramka/react/lightbox"
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"
import { createContext, type ReactNode, type Ref, useContext, useEffect, useImperativeHandle, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { cn } from "@/lib/utils"

export type Picture = { id: string; src: string; alt: string }
export type Viewer = {
  show: (pictures: Picture[], id: string, opener: HTMLElement) => void
  isOpen: () => boolean
  close: () => void
}

const Context = createContext<Viewer>({ show: () => {}, isOpen: () => false, close: () => {} })
export const usePictures = () => useContext(Context)

const control =
  "pointer-events-auto inline-flex size-10 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-foreground outline-none backdrop-blur-md transition-[background-color,opacity] hover:bg-foreground/20 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-30 max-md:size-11 [&_svg]:size-4"
// Gone while the picture is pulled down to close, so only it moves.
const chrome = "pointer-events-none absolute z-10 flex items-center gap-2 transition-opacity duration-200 group-data-pulling/viewer:opacity-0 group-data-pull-dismissing/viewer:opacity-0"

// One full-screen viewer for everything inside. In a drawer or sheet it mounts in that element,
// because outside of it the sheet would take the focus and the scrolling back.
export function Pictures({ host, ref, children }: { host?: HTMLElement | null; ref?: Ref<Viewer>; children: ReactNode }) {
  const [handle] = useState(() => Lightbox.createHandle())
  const [pictures, setPictures] = useState<Picture[]>([])
  const opener = useRef<HTMLElement | null>(null)
  const [viewer] = useState<Viewer>(() => ({
    show: (pictures, id, from) => {
      opener.current = from
      // The viewer finds the picture by its id, so the list has to be there first.
      flushSync(() => setPictures(pictures))
      handle.open(id)
    },
    isOpen: () => handle.isOpen,
    close: () => handle.close(),
  }))
  useImperativeHandle(ref, () => viewer, [viewer])

  return (
    <Context value={viewer}>
      <Lightbox.Root
        handle={handle}
        viewTransition="snappy"
        finalFocus={() => opener.current ?? false}
        onOpenChange={(open) => open && host?.setAttribute("data-viewer", "")}
        onOpenChangeComplete={(open) => !open && host?.removeAttribute("data-viewer")}
      >
        {children}
        <Screen pictures={pictures} container={host ?? undefined} close={() => handle.close()} />
      </Lightbox.Root>
    </Context>
  )
}

function Screen({ pictures, container, close }: { pictures: Picture[]; container: HTMLElement | undefined; close: () => void }) {
  const many = pictures.length > 1
  const press = useRef<{ x: number; y: number } | null>(null)
  return (
    <Lightbox.Portal container={container}>
      <Lightbox.Backdrop
        data-vaul-no-drag=""
        className="pointer-events-auto fixed inset-0 z-[100] bg-background/95 opacity-[calc(1-var(--lightbox-pull-progress,0)*0.7)] transition-opacity duration-[var(--lightbox-pull-snap-duration,300ms)] data-pulling:transition-none"
      />
      <Lightbox.Content
        aria-label="Pictures"
        data-vaul-no-drag=""
        className="group/viewer pointer-events-auto fixed inset-0 z-[100] flex flex-col overflow-hidden overscroll-contain text-foreground outline-none"
        // ramka has seen the press already. The drawer below must not start a drag of its own.
        onPointerDown={(e) => e.stopPropagation()}
        // A click beside the picture closes the viewer. A drag or a swipe does not.
        onPointerDownCapture={(e) => {
          const beside = !(e.target as Element).closest("[data-ramka-media], button")
          press.current = beside && e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null
        }}
        onClick={(e) => {
          e.stopPropagation()
          const from = press.current
          press.current = null
          if (from && e.detail === 1 && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 10) close()
        }}
      >
        <Lightbox.Slides aria-label="Pictures" aria-roledescription="carousel" className="min-h-0 w-full flex-1 [scrollbar-width:none]">
          {pictures.map((picture, index) => (
            <Lightbox.Slide key={picture.id} className="h-full min-w-full flex-[0_0_100%] px-3 pt-16 pb-14 md:px-18">
              <Lightbox.Item
                itemId={picture.id}
                index={index}
                caption={picture.alt || undefined}
                aria-label={`${index + 1} of ${pictures.length}`}
                aria-roledescription="slide"
                className="size-full"
              >
                <Lightbox.Zoom className="size-full">
                  <Sized picture={picture} />
                </Lightbox.Zoom>
              </Lightbox.Item>
            </Lightbox.Slide>
          ))}
        </Lightbox.Slides>

        <div className={cn(chrome, "top-3 right-3")}>
          <Lightbox.ZoomOut aria-label="Zoom out" title="Zoom out" className={cn(control, "max-md:hidden")}>
            <ZoomOutIcon />
          </Lightbox.ZoomOut>
          <Lightbox.ZoomIn aria-label="Zoom in" title="Zoom in" className={cn(control, "max-md:hidden")}>
            <ZoomInIcon />
          </Lightbox.ZoomIn>
          <Lightbox.Close aria-label="Close" title="Close" className={control}>
            <XIcon />
          </Lightbox.Close>
        </div>
        {many && (
          <>
            <div className={cn(chrome, "top-1/2 left-3 -translate-y-1/2 max-md:hidden")}>
              <Lightbox.Previous aria-label="Previous picture" className={control}>
                <ChevronLeftIcon />
              </Lightbox.Previous>
            </div>
            <div className={cn(chrome, "top-1/2 right-3 -translate-y-1/2 max-md:hidden")}>
              <Lightbox.Next aria-label="Next picture" className={control}>
                <ChevronRightIcon />
              </Lightbox.Next>
            </div>
          </>
        )}
        <div className={cn(chrome, "inset-x-4 bottom-4 justify-center text-sm")}>
          {many && <Lightbox.Counter className="shrink-0 tabular-nums">{({ current, total }) => `${current} of ${total}`}</Lightbox.Counter>}
          <Lightbox.Caption className="min-w-0 truncate text-muted-foreground" />
        </div>
      </Lightbox.Content>
    </Lightbox.Portal>
  )
}

// The viewer fits a picture by its real size, which only the file knows.
function Sized({ picture }: { picture: Picture }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    const image = new Image()
    image.onload = () => image.naturalWidth && setSize({ width: image.naturalWidth, height: image.naturalHeight })
    image.src = picture.src
    return () => {
      image.onload = null
    }
  }, [picture.src])
  return (
    <Lightbox.Media width={size?.width} height={size?.height} className="overflow-hidden rounded-md">
      <img src={picture.src} alt={picture.alt} width={size?.width} height={size?.height} draggable={false} className="object-contain select-none" />
    </Lightbox.Media>
  )
}

const FILE = /\.(avif|gif|jpe?g|png|svg|webp)(\?|$)|githubusercontent\.com\/|\/user-attachments\/assets\//i

// Opens a clicked picture with all pictures of the same area. A picture that links elsewhere stays a link.
export function openPicture(target: Element, area: Element, viewer: Viewer) {
  const link = target.closest("a")
  const image = target.closest("img") ?? link?.querySelector("img")
  if (!image || (link && link.href !== image.src && !FILE.test(link.href))) return false
  const images = [...area.querySelectorAll<HTMLImageElement>(".prose-issue img")]
  const pictures = images.map((i, n) => ({ id: String(n), src: i.src, alt: /^(image|img|screenshot)$/i.test(i.alt) ? "" : i.alt }))
  viewer.show(pictures, String(images.indexOf(image)), link ?? image)
  return true
}
