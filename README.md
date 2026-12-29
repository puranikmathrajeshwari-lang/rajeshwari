# Setup (10 minutes, in this order)
1. Supabase > SQL Editor: paste all of schema.sql and Run.
2. Supabase > Authentication > Sign In / Providers: turn OFF "Allow new users to sign up".
3. Authentication > Users > Add user (email, password, auto confirm).
4. SQL Editor, with your email:
   insert into staff select id from auth.users where email='you@example.com';
5. Unzip, then deploy the files to Vercel (Framework preset: Other, no build command).
   Easiest: put them in a GitHub repo and import it, or run `npx vercel --prod` inside the folder.
6. Change SHOP in config.js to your shop name.

# Test before real customers
Add a technician, create a job (test IMEI 490154203237518), move it through each status,
mark paid, deliver, print, and track it from a phone.

# Maintenance
Export the jobs table weekly (Table Editor > Export CSV). Free Supabase projects pause when idle.
Only the newest 1000 jobs are listed.
