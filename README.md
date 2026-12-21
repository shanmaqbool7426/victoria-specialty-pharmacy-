# Victoria Specialty Pharmacy — website

Fast, SEO-friendly static site for victoriaspecialitypharmacy.com. No frameworks, no dependencies: just Node 18+.

```bash
npm run dev     # local preview at http://localhost:5173 (live reload)
npm run build   # production build into ./dist
```

## 1. Turn on form emails (Web3Forms, free)

The Refill, Transfer, Vaccine and Contact forms email each submission to you.

1. Go to https://web3forms.com, enter the email that should receive the forms, and click **Create Access Key**.
2. Web3Forms emails you a key like `a1b2c3d4-....`
3. Paste it into `site.config.json`:
   ```json
   "forms": { "web3formsKey": "a1b2c3d4-...." }
   ```
4. Rebuild/redeploy. Done.

Without a key, forms only *pretend* to send on localhost (for testing). On the live site they show
"please call us" instead of silently losing a patient's request.

Free plan: 250 submissions/month. Note: emailing patient information is not HIPAA-compliant.
For full compliance later, switch to a HIPAA form service that signs a BAA.

## 2. Put the site online (Netlify, free)

1. Create a free account at https://app.netlify.com.
2. **Add new site → Deploy manually**, then drag the `dist` folder onto the page
   (or connect a GitHub repo of this folder; `netlify.toml` sets the build for you).
3. **Domain management → Add a domain** → `victoriaspecialitypharmacy.com`, and follow Netlify's DNS
   instructions at your domain registrar. HTTPS is set up automatically.

Vercel works too (`vercel.json` is included).

## 3. After launch

1. Add the site to Google Search Console and submit `https://victoriaspecialitypharmacy.com/sitemap.xml`.
2. Put the website link on the Google Business Profile.
3. Keep name, address and phone exactly the same everywhere online.

## Editing

| What | Where |
|---|---|
| Phone, fax, email, address, hours, delivery ZIPs, rating, social links, form key | `site.config.json` |
| Page text | `src/pages/*.html` |
| Header / footer | `src/partials/` |
| Colors, fonts, layout | `src/assets/css/styles.css` |
| Photos | `src/assets/img/photos/` (replace a file with the same name to swap a photo) |
