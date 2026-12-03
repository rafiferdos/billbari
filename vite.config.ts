import { defineConfig } from "vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import { nitro } from "nitro/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig(({ mode }) => {
  const isProd = mode === "production" || process.env.NODE_ENV === "production"
  if (isProd) {
    process.env.NODE_ENV = "production"
  }

  // No enforcing CSP: the theme script and <style id="bb-themes"> are inline and would be blocked.
  const securityHeaders: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    // only on Vercel's https; HSTS on a local http preview would pin localhost
    ...(process.env.VERCEL ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains" } : {}),
  }

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      ...(isProd ? [] : [devtools()]),
      tailwindcss(),
      tanstackStart(),
      nitro({
        routeRules: { "/**": { headers: securityHeaders } },
        vercel: {
          functions: {
            maxDuration: 60,
          },
        },
      }),
      viteReact(),
    ],
    define: {
      "process.env.NODE_ENV": JSON.stringify(isProd ? "production" : "development"),
    },
  }
})
