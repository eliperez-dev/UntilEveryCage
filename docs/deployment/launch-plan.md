# Move untileverycage.org to the new website

The new website and database already run on Render. We only need to change
where the existing domain sends visitors. You keep ownership of the domain;
there is no need to transfer it or move the database.

## The steps

1. **Open Render.** Choose the Until Every Cage web service, then
   **Settings → Custom Domains → Add Custom Domain**. Add
   **untileverycage.org**. Render also adds the www address and redirects it
   to the address without www. [Render instructions](https://render.com/docs/custom-domains)
2. **Open Netlify.** Go to **Domains → untileverycage.org → DNS records**.
   Save a copy of the current records so we can undo the change.
3. **Point the website records to Render.** Replace the old website records
   for the main address and www with the exact records Render gives us.
   Remove conflicting NETLIFY/NETLIFYv6 records for those two names if present.
   Leave email records, other subdomains and nameservers alone.
   [Netlify instructions](https://docs.netlify.com/manage/domains/manage-domains/manage-dns-records/)
   · [Why the old Netlify records may need replacing](https://answers.netlify.com/t/support-guide-what-are-the-netlify-and-netlifyv6-type-dns-records-how-do-i-delete-these-records/17430/1)
4. **Go back to Render and verify the domain.** Wait until HTTPS works normally
   at both addresses. Some visitors may briefly see the old site while their
   network catches up. Do not announce the launch until the new address works.
5. **Update the app's website/email-link settings.** Use the new domain for new
   email links and permit its browser origin. Keep the existing Render address
   working so old links and the maintenance job continue to work.
6. **Check the new address on desktop and phone.** Open the map, search, open a
   record, visit Community and download a small data selection. An authorized
   test should also check submitting, moderation and email delivery.

## Keep a way back

Keep the old Netlify site and saved records during the switch. If the domain
setup fails, restore its old website records, provided the old site is still
safe to serve. For a Render application problem, use its last working revision.
Do not delete a database or either hosting project to undo the domain change.

Nothing has been switched yet. The public launch checks passed, but private
Render settings still need checking after sign-in. The earlier review did not
submit posts, approve them or send email.

The [robots.txt draft](robots.txt) allows public crawling and excludes private/
development API paths. It is a draft, not the live website file. No sitemap is
declared because one has not been verified. Hash routes are not sent to a web
server, so robots rules cannot protect private pages; authentication does that.

Developers can find the exact configuration and recovery details in
[production operations](production-operations.md). The
[user/operator manual](user-operator-manual.md) covers day-to-day use.
