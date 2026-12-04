# Event Registration System

A beginner-friendly event registration system built for the Web Programming assignment.

## Requirements covered

- Admin can add, view, update and delete events.
- Users can register, log in, log out, browse events, register for events and cancel.
- Passwords are hashed using bcryptjs.
- Sessions are stored in MongoDB.
- Available seats decrease on registration and increase on cancellation.
- A full event cannot be registered for.
- Only admins can manage events.
- Users can only view/cancel their own registrations.
- Browser and server validation.
- Security measures include Helmet, rate limiting, password hashing, protected routes, safe text rendering, input checks, and environment variables.

## Setup

1. Install Node.js and MongoDB, or create a MongoDB Atlas database.
2. Open this folder in VS Code.
3. Run `npm install`.
4. Copy `.env.example` to a new file named `.env`.
5. Put your MongoDB connection string in `MONGODB_URI`.
6. Change `SESSION_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
7. Run `npm start`.
8. Open http://localhost:3000.

Do not open the HTML with Live Server. Express serves the frontend and API from the same origin.

## Admin login

Use the email and password configured in `.env`. The first admin account is created automatically when the server connects to MongoDB.

## Main API routes

| Method | URL | Purpose |
|---|---|---|
| POST | /api/register | Create user account |
| POST | /api/login | Log in |
| POST | /api/logout | Log out |
| GET | /api/me | Check current user |
| GET | /api/events | List events |
| POST | /api/events | Admin creates event |
| PUT | /api/events/:id | Admin updates event |
| DELETE | /api/events/:id | Admin deletes event |
| POST | /api/events/:id/register | User registers for event |
| GET | /api/my-registrations | List current user's registrations |
| DELETE | /api/registrations/:id | Cancel own registration |

## Security notes for the report

1. **Password exposure / weak authentication:** Passwords are hashed with bcryptjs. The application never sends password hashes to the browser. Sessions use HTTP-only cookies and are stored in MongoDB.
2. **Broken access control:** `requireLogin` and `requireAdmin` protect routes. A user can only query or delete registrations belonging to their own account.
3. **Cross-site scripting (XSS):** Event titles and venues are inserted into the page using `textContent`, not HTML string interpolation.
4. **NoSQL injection / invalid input:** Server routes check data types and validate fields. User-supplied objects are not passed directly as MongoDB query filters.
5. **Brute-force login attempts:** Login and account creation routes use rate limiting.
6. **Secrets in source control:** `.env` is excluded by `.gitignore`; use `.env.example` as a template.

## Important limitations before production deployment

This is an assignment-level starter project, not a fully audited production ticketing system. For a public production service, add CSRF protection, HTTPS, stricter session controls, email verification, event-date rules, and use MongoDB transactions for fully atomic multi-document seat/registration changes. Review your hosting provider's session and cookie requirements.

## Suggested Git history

Make these commits yourself as you build and test. Do not claim commits you did not make.

1. `Initial version: create Express server and MongoDB models`
2. `Add user authentication and event management`
3. `Add event registration, cancellation and seat validation`
4. `Improve input validation and security protections`
