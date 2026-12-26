/** @type {import('next').NextConfig} */
module.exports = {
  transpilePackages: ['@plunk/ui'],
  ...(process.env.VERCEL ? {} : {output: 'standalone'}),
  // Keep the dashboard session first-party when the API is on Railway.
  rewrites: async () => process.env.ARAGON_API_ORIGIN
    ? [{source: '/api/plunk/:path*', destination: process.env.ARAGON_API_ORIGIN + '/:path*'}]
    : [],
  // Approving an app on /connect must not be possible from a page that shows it inside a frame
  headers: async () => [
    {
      source: '/connect/:path*',
      headers: [
        {key: 'Content-Security-Policy', value: "frame-ancestors 'none'"},
        {key: 'X-Frame-Options', value: 'DENY'},
      ],
    },
  ],
};
