# Lessons

## Static export fails on dynamic routes with no entries

`next.config.ts` uses `output: export`. A dynamic route (`[slug]`) whose `generateStaticParams()` returns an empty array fails the build with "missing generateStaticParams()". Do not ship a new collection's route (e.g. `src/app/experiments/[slug]`) before it has at least one entry; ship the route together with its first content.

## Shipping code separately from draft content

Draft branches mix code and content commits. To ship only the code: branch from `main`, `git checkout <draft> -- src scripts`, leave `content/` and `public/data|images/blog/<slug>/` behind, then `npm run build` to check. When verifying in a separate worktree, keep it on the same drive as the main checkout: a `node_modules` junction across drives breaks webpack resolution.
