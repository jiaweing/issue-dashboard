// What the page asks GitHub's GraphQL. The Worker passes on exactly these with the login of a visitor, and nothing else.
export const REPOS = `query($login: String!, $after: String) { repositoryOwner(login: $login) { repositories(first: 100, after: $after, isArchived: false, ownerAffiliations: [OWNER]) {
  pageInfo { hasNextPage endCursor } nodes { nameWithOwner url isPrivate owner { avatarUrl } hasIssuesEnabled issues(states: OPEN) { totalCount } } } } }`
export const COMMENTS = `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Issue { url comments(last: 1) { nodes { author { login avatar_url: avatarUrl } createdAt bodyText } } } } }`
export const QUERIES = [REPOS, COMMENTS]
