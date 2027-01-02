import { useMemory } from "@/components/ui/picker-list"
import { loginNow, MEMORY } from "@/lib/login"
import { createMemory } from "@/lib/recent"

// What was picked, opened and searched last, and what is pinned. Each account has its own on this device, and nobody else gets it.
// Lists of the same thing share it: "repo", "label", "name", "account", "issue" and "search".
export const memory = createMemory({ key: () => `${MEMORY}:${loginNow()}` })
export const useRemembered = (name: string) => useMemory(memory, name)
