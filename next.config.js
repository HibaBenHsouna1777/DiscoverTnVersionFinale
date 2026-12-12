/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    domains: ["localhost", "vercel-blob.com"],
    unoptimized: true,
  },
  experimental: {
    allowedDevOrigins: ["localhost", "127.0.0.1"],
  },
  // Old URL families, kept working after the move to one route per kind of page.
  async redirects() {
    return [
      { source: "/cities-regions", destination: "/cities", permanent: true },
      { source: "/cities-regions/regions/:slug", destination: "/regions/:slug", permanent: true },
      { source: "/cities-regions/:slug", destination: "/cities/:slug", permanent: true },
      { source: "/cities-and-regions/tunis/carthage", destination: "/cities/carthage", permanent: true },
      { source: "/cities-and-regions/:region/:city/attractions/:id", destination: "/attractions/:id", permanent: true },
      { source: "/cities-and-regions/:region/:city/restaurants/:id", destination: "/restaurants/:id", permanent: true },
      { source: "/cities-and-regions/:region/:city", destination: "/cities/:city", permanent: true },
      { source: "/carthage", destination: "/cities/carthage", permanent: true },
      { source: "/sidi-bou-said", destination: "/cities/sidi-bou-said", permanent: true },
      { source: "/regions/cities/:slug", destination: "/cities/:slug", permanent: true },
      { source: "/regions/details/:id", destination: "/regions/:id", permanent: true },
      { source: "/regions/:old(north-tunisia|central-tunisia|south-tunisia)", destination: "/regions", permanent: true },
      { source: "/governorates/details/:id", destination: "/governorates/:id", permanent: true },
      { source: "/:kind(attractions|restaurants|activities)/:city/:id", destination: "/:kind/:id", permanent: true },
    ]
  },
}

module.exports = nextConfig
