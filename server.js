require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// ---------- Database models ----------

const userSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ["user", "admin"], default: "user" }
}, { timestamps: true });

const eventSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 100 },
    date: { type: Date, required: true },
    venue: { type: String, required: true, trim: true, maxlength: 150 },
    seatLimit: { type: Number, required: true, min: 1 },
    seatsAvailable: { type: Number, required: true, min: 0 }
}, { timestamps: true });

const registrationSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true }
}, { timestamps: true });

// A user cannot register for the same event twice.
registrationSchema.index({ user: 1, event: 1 }, { unique: true });

const User = mongoose.model("User", userSchema);
const Event = mongoose.model("Event", eventSchema);
const Registration = mongoose.model("Registration", registrationSchema);

// ---------- Middleware ----------

app.use(helmet());
app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: false }));

app.use(session({
    secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
        mongoUrl: process.env.MONGODB_URI
    }),
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 1000 * 60 * 60
    }
}));

app.use(express.static(path.join(__dirname, "public")));

// Limit repeated login/register attempts.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts. Please try again later." }
});

// Require a logged-in user.
function requireLogin(req, res, next) {
    if (!req.session.user) {
        return res.status(401).json({ message: "Please log in first." });
    }
    next();
}

// Require an administrator.
function requireAdmin(req, res, next) {
    if (!req.session.user || req.session.user.role !== "admin") {
        return res.status(403).json({ message: "Admin access required." });
    }
    next();
}

// Validate ordinary text fields. Reject objects/arrays to reduce NoSQL injection risk.
function validText(value, maxLength) {
    return typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLength;
}

function validEventInput(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) return false;

    const date = new Date(body.date);
    const seats = Number(body.seatLimit);

    return validText(body.title, 100) &&
        validText(body.venue, 150) &&
        typeof body.date === "string" &&
        !Number.isNaN(date.getTime()) &&
        Number.isInteger(seats) &&
        seats >= 1 &&
        seats <= 100000;
}

// ---------- Authentication routes ----------

// Create a normal user account.
app.post("/api/register", authLimiter, async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (!validText(name, 60) ||
            typeof email !== "string" ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            typeof password !== "string" ||
            password.length < 8 ||
            password.length > 100) {
            return res.status(400).json({
                message: "Enter a valid name, email and password (at least 8 characters)."
            });
        }

        const cleanEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({ email: cleanEmail });

        if (existingUser) {
            return res.status(409).json({ message: "Email is already registered." });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const user = await User.create({
            name: name.trim(),
            email: cleanEmail,
            password: hashedPassword,
            role: "user"
        });

        req.session.user = {
            id: user._id.toString(),
            name: user.name,
            email: user.email,
            role: user.role
        };

        res.status(201).json({ message: "Account created successfully.", user: req.session.user });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "Email is already registered." });
        }
        console.error(error);
        res.status(500).json({ message: "Could not create account." });
    }
});

// Log in.
app.post("/api/login", authLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;

        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({ message: "Email and password are required." });
        }

        const user = await User.findOne({ email: email.trim().toLowerCase() });

        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ message: "Incorrect email or password." });
        }

        // Regenerate session ID after login to reduce session fixation risk.
        req.session.regenerate((error) => {
            if (error) return res.status(500).json({ message: "Could not start session." });

            req.session.user = {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                role: user.role
            };

            req.session.save((saveError) => {
                if (saveError) return res.status(500).json({ message: "Could not save session." });
                res.json({ message: "Login successful.", user: req.session.user });
            });
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Login failed." });
    }
});

// Log out.
app.post("/api/logout", requireLogin, (req, res) => {
    req.session.destroy((error) => {
        if (error) return res.status(500).json({ message: "Logout failed." });
        res.clearCookie("connect.sid");
        res.json({ message: "Logged out successfully." });
    });
});

// Check current login state.
app.get("/api/me", (req, res) => {
    res.json({ user: req.session.user || null });
});

// ---------- Event routes ----------

// Anyone can view events.
app.get("/api/events", async (req, res) => {
    try {
        const events = await Event.find().sort({ date: 1 });
        res.json(events);
    } catch (error) {
        res.status(500).json({ message: "Could not load events." });
    }
});

// Admin creates an event.
app.post("/api/events", requireAdmin, async (req, res) => {
    try {
        if (!validEventInput(req.body)) {
            return res.status(400).json({ message: "Please provide valid event details." });
        }

        const event = await Event.create({
            title: req.body.title.trim(),
            date: new Date(req.body.date),
            venue: req.body.venue.trim(),
            seatLimit: Number(req.body.seatLimit),
            seatsAvailable: Number(req.body.seatLimit)
        });

        res.status(201).json({ message: "Event created.", event });
    } catch (error) {
        res.status(500).json({ message: "Could not create event." });
    }
});

// Admin updates an event.
app.put("/api/events/:id", requireAdmin, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id) || !validEventInput(req.body)) {
            return res.status(400).json({ message: "Invalid event details." });
        }

        const event = await Event.findById(req.params.id);
        if (!event) return res.status(404).json({ message: "Event not found." });

        const registeredCount = event.seatLimit - event.seatsAvailable;
        const newLimit = Number(req.body.seatLimit);

        if (newLimit < registeredCount) {
            return res.status(400).json({
                message: "Seat limit cannot be lower than the number of existing registrations."
            });
        }

        event.title = req.body.title.trim();
        event.date = new Date(req.body.date);
        event.venue = req.body.venue.trim();
        event.seatLimit = newLimit;
        event.seatsAvailable = newLimit - registeredCount;

        await event.save();
        res.json({ message: "Event updated.", event });
    } catch (error) {
        res.status(500).json({ message: "Could not update event." });
    }
});

// Delete an event (Admin only)
app.delete("/api/events/:id", requireAdmin, async (req, res) => {
    try {
        const eventId = req.params.id;

        // Check whether anyone has registered for this event
        const registrationCount = await Registration.countDocuments({
            event: eventId
        });

        // Prevent deletion if at least one registration exists
        if (registrationCount > 0) {
            return res.status(409).json({
                message: "This event cannot be deleted because users have already registered."
            });
        }

        // Delete the event if there are no registrations
        const deletedEvent = await Event.findByIdAndDelete(eventId);

        if (!deletedEvent) {
            return res.status(404).json({
                message: "Event not found."
            });
        }

        res.json({
            message: "Event deleted successfully."
        });

    } catch (error) {
        console.error("Event deletion error:", error);
        res.status(500).json({
            message: "Failed to delete event."
        });
    }
});

// ---------- User registration routes ----------

// Register the logged-in user for an event.
app.post("/api/events/:id/register", requireLogin, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid event ID." });
        }

        const event = await Event.findById(req.params.id);
        if (!event) return res.status(404).json({ message: "Event not found." });

        // Conditional update prevents seatsAvailable from going below zero.
        const updatedEvent = await Event.findOneAndUpdate(
            { _id: event._id, seatsAvailable: { $gt: 0 } },
            { $inc: { seatsAvailable: -1 } },
            { new: true }
        );

        if (!updatedEvent) {
            return res.status(400).json({ message: "Sorry, this event is full." });
        }

        try {
            await Registration.create({
                user: req.session.user.id,
                event: event._id
            });
        } catch (error) {
            // Restore the seat if the user was already registered.
            await Event.updateOne({ _id: event._id }, { $inc: { seatsAvailable: 1 } });

            if (error.code === 11000) {
                return res.status(409).json({ message: "You are already registered for this event." });
            }
            throw error;
        }

        res.status(201).json({ message: "Registration successful." });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not register for event." });
    }
});

// A user can see only their own registrations.
app.get("/api/my-registrations", requireLogin, async (req, res) => {
    try {
        const registrations = await Registration.find({
            user: req.session.user.id
        }).populate("event");

        res.json(registrations);
    } catch (error) {
        res.status(500).json({ message: "Could not load your registrations." });
    }
});

// Cancel the logged-in user's own registration.
app.delete("/api/registrations/:id", requireLogin, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid registration ID." });
        }

        const registration = await Registration.findOneAndDelete({
            _id: req.params.id,
            user: req.session.user.id
        });

        if (!registration) {
            return res.status(404).json({ message: "Registration not found." });
        }

        await Event.updateOne(
            { _id: registration.event },
            { $inc: { seatsAvailable: 1 } }
        );

        res.json({ message: "Registration cancelled." });
    } catch (error) {
        res.status(500).json({ message: "Could not cancel registration." });
    }
});

// ---------- Create the first admin account ----------

async function createAdmin() {
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    if (!email || !password) {
        console.log("Admin account not created. Set ADMIN_EMAIL and ADMIN_PASSWORD in .env.");
        return;
    }

    const existingAdmin = await User.findOne({ email: email.toLowerCase() });
    if (existingAdmin) return;

    const hashedPassword = await bcrypt.hash(password, 12);

    await User.create({
        name: process.env.ADMIN_NAME || "System Admin",
        email: email.toLowerCase(),
        password: hashedPassword,
        role: "admin"
    });

    console.log("Initial admin account created.");
}

// ---------- Start after MongoDB connects ----------

mongoose.connect(process.env.MONGODB_URI)
    .then(async () => {
        console.log("Connected to MongoDB.");
        await createAdmin();

        app.listen(PORT, () => {
            console.log("Server running at http://localhost:" + PORT);
        });
    })
    .catch((error) => {
        console.error("MongoDB connection failed:", error.message);
        process.exit(1);
    });
