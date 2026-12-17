# Welcome to your Lovable project

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Responsive preview

Use Node 22 and run these commands from the project directory.

```sh
npm ci
PRIME_FRESH_DB_PATH="$PWD/.enquiries.local/responsive-preview.sqlite" npm run dev -- --host 127.0.0.1 --port 5198 --strictPort
```

Open [the website](http://127.0.0.1:5198/) and [the admin panel](http://127.0.0.1:5198/admin). The first visit to the empty local admin database offers account setup. The same file retains your changes between restarts. Use the browser's responsive device toolbar to resize either page.

Product descriptions, media and visibility are under Products & Packaging. Rates, purchasing minimums and availability are under Pricing & Delivery. Use Update Stock on the dashboard to record inventory movements. Business contact details and FAQs are under Settings. View Orders opens the intake decisions and history.

For an existing Supabase deployment, apply `database/migrations/008_order_intake_and_storefront_faqs.sql` before deploying the Pages build.
