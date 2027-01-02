# Rules

A rule says which cards stay. Use it in one panel, in several or on the whole board, and the numbers and stats follow. Rules can have a name, be turned off for a while and be sent as a link.

The quickest one is a right click on a repo, a label or a person, then "Hide this" or "Show only this". In a filter, `Alt` and a click leaves one out.

For more than that, open **Rules** on the board. Build it from fields, or type it:

| Rule | What stays |
| --- | --- |
| `-repo:owner/name` | Everything but that repo |
| `label:bug,docs` | Bugs and docs |
| `label:bug updated:>7d` | Bugs without a change for 7 days |
| `priority:high assignee:none` | High priority that nobody has |
| `created:<24h` | Opened in the last 24 hours |
| `title:login` or just `login` | "login" in the title |
| `repo:~api` | Repos with "api" in the name |
| `label:bug OR label:docs` | One or the other |
| `-(owner:acme label:question)` | Everything but the questions of one owner |

## Fields

| Field | |
| --- | --- |
| `repo:` `owner:` | `owner/name`, or only the name of the repo |
| `label:` | A label. `label:web` also finds `area:web`, and `label:area:` finds issues without an area |
| `type:` `priority:` `effort:` | The end of labels such as `type:bug` and `priority:high` |
| `state:` | `open` or `closed` |
| `author:` `assignee:` `person:` | A GitHub name. `person:` is anybody who opened it, has it or commented last |
| `title:` | Words in the title |
| `created:` `updated:` | `>7d` is older than 7 days, `<7d` is newer. Also `h`, `w`, `mo` and `y` |

## Signs

- A space means "and", a comma means "one of these", and `OR` with brackets makes groups.
- `-` or `NOT` in front turns a part around.
- `~` after the colon looks for a part of the text.
- `none` finds issues without one, such as `label:none`.
- Quotes keep words together: `label:"good first issue"`.

The stats know the people and titles of open issues only, so rules about them do not count for older closed ones.
