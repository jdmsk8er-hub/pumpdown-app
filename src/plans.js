export const PLAN_COLORS = { technician: "#38BDF8", supervisor: "#9D7CFF", contractor: "#E83FB0" };
export const ROLE_LABEL = { technician: "Technician", supervisor: "Supervisor", contractor: "Contractor" };
export const PLANS = [
  { id: "technician", name: "Technician", price: "9.99",  limit: 5,  seats: "Just you",                      storesNote: "Up to 5 locations",        circuitsNote: "Up to 600 circuits",                    blurb: "For the solo tech running a route." },
  { id: "supervisor", name: "Supervisor", price: "24.99", limit: 15, seats: "You + 3 invited technicians",   storesNote: "15 locations shared across your team", circuitsNote: "Up to 1,800 circuits across your team", blurb: "For leads covering a bigger territory.", badge: "FOR SMALL TEAMS" },
  { id: "contractor", name: "Contractor", price: "49.99", limit: 50, seats: "2 supervisors + 10 technicians", storesNote: "50 locations shared across your team", circuitsNote: "Up to 6,000 circuits across your team", blurb: "For fleets and service contractors." },
];
export const planById = (id) => PLANS.find((p) => p.id === id);

// add-ons (the real prices live in Stripe; these are for display)
export const SEAT_PRICE = "4.99";
export const TOPUP_PRICE = "4.99";
export const TOPUP_ANSWERS = 135;   // about $3.00 of AI at ~2.2 cents an answer
export const PRICE_BY_PLAN = Object.fromEntries(PLANS.map((p) => [p.id, p.price]));
