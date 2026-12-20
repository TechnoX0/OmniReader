import { handleUpdate } from "./update.ts";

export interface Env {
    /** "owner/name" of the GitHub repo that holds the releases (a plain variable in wrangler.jsonc). */
    GITHUB_REPO?: string;
    /** Set with `wrangler secret put GITHUB_TOKEN`: read-only access to that repo's contents. */
    GITHUB_TOKEN?: string;
}

export default {
    async fetch(request, env) {
        const update = await handleUpdate(request, {
            repo: env.GITHUB_REPO,
            token: env.GITHUB_TOKEN,
            fetch: (input, init) => fetch(input, init),
        });
        if (update) return update;
        return new Response("OmniReader update feed", { status: 404 });
    },
} satisfies ExportedHandler<Env>;
