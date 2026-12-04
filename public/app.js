const message = document.getElementById("message");
const eventsArea = document.getElementById("events");
const authSection = document.getElementById("authSection");
const adminSection = document.getElementById("adminSection");
const mySection = document.getElementById("mySection");
const welcome = document.getElementById("welcome");
const logoutBtn = document.getElementById("logoutBtn");
const eventForm = document.getElementById("eventForm");

let currentUser = null;

// One helper for sending requests to the backend.
function request(url, options = {}) {
    return fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        },
        credentials: "same-origin"
    }).then(async function(response) {
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Request failed.");
        }

        return data;
    });
}

function showMessage(text, isError = false) {
    message.textContent = text;
    message.className = isError ? "error" : "success";
}

function clearForm() {
    eventForm.reset();
    eventForm.elements.eventId.value = "";
    document.getElementById("saveEventBtn").textContent = "Add event";
}

function updatePage() {
    const loggedIn = Boolean(currentUser);

    authSection.classList.toggle("hidden", loggedIn);
    logoutBtn.classList.toggle("hidden", !loggedIn);
    mySection.classList.toggle("hidden", !loggedIn);
    adminSection.classList.toggle("hidden", !loggedIn || currentUser.role !== "admin");

    welcome.textContent = loggedIn
        ? "Logged in as " + currentUser.name + " (" + currentUser.role + ")"
        : "Not logged in";
}

function loadEvents() {
    request("/api/events")
        .then(function(events) {
            eventsArea.innerHTML = "";

            if (events.length === 0) {
                eventsArea.textContent = "No events have been added yet.";
                return;
            }

            events.forEach(function(event) {
                const card = document.createElement("article");
                card.className = "event-card";

                // textContent is used for user-provided text to prevent XSS.
                const title = document.createElement("h3");
                title.textContent = event.title;

                const date = document.createElement("p");
                date.textContent = "Date: " + new Date(event.date).toLocaleString();

                const venue = document.createElement("p");
                venue.textContent = "Venue: " + event.venue;

                const seats = document.createElement("p");
                seats.textContent = "Available seats: " + event.seatsAvailable +
                    " / " + event.seatLimit;

                card.append(title, date, venue, seats);

                if (currentUser) {
                    const registerBtn = document.createElement("button");
                    registerBtn.textContent = "Register";
                    registerBtn.disabled = event.seatsAvailable <= 0;
                    registerBtn.addEventListener("click", function() {
                        request("/api/events/" + event._id + "/register", {
                            method: "POST",
                            body: JSON.stringify({})
                        })
                        .then(function(result) {
                            showMessage(result.message);
                            refreshPage();
                        })
                        .catch(function(error) {
                            showMessage(error.message, true);
                        });
                    });
                    card.appendChild(registerBtn);
                }

                if (currentUser && currentUser.role === "admin") {
                    const editBtn = document.createElement("button");
                    editBtn.textContent = "Edit";
                    editBtn.className = "secondary";
                    editBtn.addEventListener("click", function() {
                        eventForm.elements.eventId.value = event._id;
                        eventForm.elements.title.value = event.title;
                        eventForm.elements.date.value = toLocalDateTime(event.date);
                        eventForm.elements.venue.value = event.venue;
                        eventForm.elements.seatLimit.value = event.seatLimit;
                        document.getElementById("saveEventBtn").textContent = "Update event";
                        window.scrollTo({ top: 0, behavior: "smooth" });
                    });
                    card.appendChild(editBtn);

                    const deleteBtn = document.createElement("button");
                    deleteBtn.textContent = "Delete";
                    deleteBtn.className = "secondary";
                    deleteBtn.addEventListener("click", function() {
                        if (!confirm("Delete this event and its registrations?")) return;

                        request("/api/events/" + event._id, { method: "DELETE" })
                            .then(function(result) {
                                showMessage(result.message);
                                refreshPage();
                            })
                            .catch(function(error) {
                                showMessage(error.message, true);
                            });
                    });
                    card.appendChild(deleteBtn);
                }

                eventsArea.appendChild(card);
            });
        })
        .catch(function(error) {
            showMessage(error.message, true);
        });
}

function toLocalDateTime(dateValue) {
    const date = new Date(dateValue);
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
}

function loadMyRegistrations() {
    if (!currentUser) return;

    request("/api/my-registrations")
        .then(function(registrations) {
            const area = document.getElementById("myRegistrations");
            area.innerHTML = "";

            if (registrations.length === 0) {
                area.textContent = "You have no registrations.";
                return;
            }

            registrations.forEach(function(registration) {
                const row = document.createElement("div");
                row.className = "event-card";

                const title = document.createElement("strong");
                title.textContent = registration.event
                    ? registration.event.title
                    : "Event no longer available";

                const cancelBtn = document.createElement("button");
                cancelBtn.textContent = "Cancel registration";
                cancelBtn.className = "secondary";
                cancelBtn.addEventListener("click", function() {
                    request("/api/registrations/" + registration._id, {
                        method: "DELETE"
                    })
                    .then(function(result) {
                        showMessage(result.message);
                        refreshPage();
                    })
                    .catch(function(error) {
                        showMessage(error.message, true);
                    });
                });

                row.append(title, document.createElement("br"), cancelBtn);
                area.appendChild(row);
            });
        })
        .catch(function(error) {
            showMessage(error.message, true);
        });
}

function refreshPage() {
    updatePage();
    loadEvents();
    loadMyRegistrations();
}

document.getElementById("registerForm").addEventListener("submit", function(event) {
    event.preventDefault();

    const form = event.target;
    const body = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        password: form.elements.password.value
    };

    if (body.password.length < 8) {
        showMessage("Password must contain at least 8 characters.", true);
        return;
    }

    request("/api/register", {
        method: "POST",
        body: JSON.stringify(body)
    })
    .then(function(result) {
        currentUser = result.user;
        form.reset();
        showMessage(result.message);
        refreshPage();
    })
    .catch(function(error) {
        showMessage(error.message, true);
    });
});

document.getElementById("loginForm").addEventListener("submit", function(event) {
    event.preventDefault();

    const form = event.target;
    const body = {
        email: form.elements.email.value.trim(),
        password: form.elements.password.value
    };

    request("/api/login", {
        method: "POST",
        body: JSON.stringify(body)
    })
    .then(function(result) {
        currentUser = result.user;
        form.reset();
        showMessage(result.message);
        refreshPage();
    })
    .catch(function(error) {
        showMessage(error.message, true);
    });
});

logoutBtn.addEventListener("click", function() {
    request("/api/logout", { method: "POST" })
        .then(function(result) {
            currentUser = null;
            showMessage(result.message);
            refreshPage();
        })
        .catch(function(error) {
            showMessage(error.message, true);
        });
});

eventForm.addEventListener("submit", function(event) {
    event.preventDefault();

    const eventId = eventForm.elements.eventId.value;
    const body = {
        title: eventForm.elements.title.value.trim(),
        date: eventForm.elements.date.value,
        venue: eventForm.elements.venue.value.trim(),
        seatLimit: Number(eventForm.elements.seatLimit.value)
    };

    if (!body.title || !body.venue || !body.date ||
        !Number.isInteger(body.seatLimit) || body.seatLimit < 1) {
        showMessage("Please complete all event fields correctly.", true);
        return;
    }

    const url = eventId ? "/api/events/" + eventId : "/api/events";
    const method = eventId ? "PUT" : "POST";

    request(url, {
        method: method,
        body: JSON.stringify(body)
    })
    .then(function(result) {
        showMessage(result.message);
        clearForm();
        refreshPage();
    })
    .catch(function(error) {
        showMessage(error.message, true);
    });
});

document.getElementById("clearEventBtn").addEventListener("click", clearForm);

// Check whether a user is already logged in when the page opens.
request("/api/me")
    .then(function(result) {
        currentUser = result.user;
        refreshPage();
    })
    .catch(function() {
        currentUser = null;
        refreshPage();
    });
