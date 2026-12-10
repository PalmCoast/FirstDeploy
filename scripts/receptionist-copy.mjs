// Source copy for /ai-receptionist/<industry>/<city>/ and /demos/<industry>/.
// Product facts allowed on these pages: about 2 minutes, $49 setup, $29/mo, 70+ live AI apps.

export const CITIES = [
  { slug: "palm-coast", name: "Palm Coast", state: "Florida", note: "Palm Coast spreads across Flagler County between the Intracoastal Waterway and the Atlantic, so a customer in one neighborhood is often a long drive from a shop that has already closed." },
  { slug: "jacksonville", name: "Jacksonville", state: "Florida", note: "Jacksonville runs along the St. Johns River and the coast, and a question from the other side of the city often lands after a small office has locked the door." },
  { slug: "orlando", name: "Orlando", state: "Florida", note: "Orlando sits inland in central Florida, where summer storms roll through in the afternoon and visitors are still looking things up well into the evening." },
  { slug: "tampa", name: "Tampa", state: "Florida", note: "Tampa wraps around the bay, and evening traffic on the bridges is a familiar reason someone writes a local business instead of waiting on hold." },
  { slug: "miami", name: "Miami", state: "Florida", note: "Miami stays up late. Residents and visitors are still checking a local business well after a small front desk has gone home." },
  { slug: "daytona-beach", name: "Daytona Beach", state: "Florida", note: "Daytona Beach draws weekend visitors along the Volusia County shore, and a lot of those questions show up outside a weekday schedule." },
  { slug: "atlanta", name: "Atlanta", state: "Georgia", note: "Atlanta's neighborhoods sit far apart, and an after-work question often arrives once the shop or office has already closed." },
  { slug: "charlotte", name: "Charlotte", state: "North Carolina", note: "Charlotte has grown across Mecklenburg County, and newer residents often look up a local business in the evening, after the posted hours." },
  { slug: "new-york", name: "New York", state: "New York", note: "In New York a question can come from another borough, long after a small office has forwarded its phone." },
  { slug: "chicago", name: "Chicago", state: "Illinois", note: "Chicago winters push people indoors, and a question about a next-day visit often arrives after dark." },
  { slug: "dallas", name: "Dallas", state: "Texas", note: "Dallas evenings stay warm for much of the year, and a customer checking a local business often does it from the car after the posted close." },
  { slug: "houston", name: "Houston", state: "Texas", note: "Houston is a wide, humid Gulf city, and storm season is when after-hours questions about a home or a visit tend to show up together." },
  { slug: "austin", name: "Austin", state: "Texas", note: "Austin's evenings stay busy, and a customer scrolling after work is a common time to ask a local business a simple question." },
  { slug: "phoenix", name: "Phoenix", state: "Arizona", note: "Phoenix heat runs well into the evening for much of the year, which is when a home question stops being something to save for morning." },
  { slug: "los-angeles", name: "Los Angeles", state: "California", note: "Los Angeles covers a long stretch of neighborhoods, and someone stuck in traffic after sunset will often write instead of calling." },
  { slug: "san-diego", name: "San Diego", state: "California", note: "San Diego's mild evenings keep people out, and a question about tomorrow's visit often comes in after a small office has closed." },
  { slug: "san-francisco", name: "San Francisco", state: "California", note: "San Francisco cools off at night, and a customer in another neighborhood will often ask after the front desk has left." },
  { slug: "seattle", name: "Seattle", state: "Washington", note: "Seattle's long rainy season is when someone notices a drip or a cold room and looks up a local business after hours." },
  { slug: "denver", name: "Denver", state: "Colorado", note: "Denver's weather can change in a single day, and a sudden cold snap is a common reason someone checks a local business after closing." },
  { slug: "boston", name: "Boston", state: "Massachusetts", note: "Boston winters run long, and a question about a visit or a repair often waits until someone is home for the evening." },
  { slug: "philadelphia", name: "Philadelphia", state: "Pennsylvania", note: "Philadelphia's close-set neighborhoods mean a small problem at home still sends someone to a local website after the office is closed." },
  { slug: "nashville", name: "Nashville", state: "Tennessee", note: "Nashville stays busy in the evening, and both visitors and residents look up local businesses past a typical closing time." },
  { slug: "las-vegas", name: "Las Vegas", state: "Nevada", note: "Las Vegas runs late, so a question that would be a daytime call in another city often arrives here at night." },
  { slug: "minneapolis", name: "Minneapolis", state: "Minnesota", note: "Minneapolis winters are severe, and a no-heat or frozen-pipe question does not wait for the next morning's open." },
  { slug: "detroit", name: "Detroit", state: "Michigan", note: "Detroit's cold months make a heating or plumbing question time-sensitive, and it often shows up after the shop has closed." },
];

export const INDUSTRIES = [
  {
    slug: "plumber",
    name: "plumber",
    titleNoun: "plumber",
    demoId: "plumber",
    demoName: "Harbor Lane Plumbing",
    h1: (city) => `After-hours plumber questions in ${city.name}`,
    title: (city) => `After-hours plumber questions in ${city.name}, ${city.state} | Deploy in 2 Minutes`,
    description: (city) => `When a ${city.name} customer asks about a leak, hours, or a visit after the shop is closed, a website chat assistant can answer from your site and take a message. Live in about 2 minutes.`,
    lead: "A dripping pipe, a water heater that quit, or a drain that will not clear rarely waits for the next business morning. The person searching at night wants hours, a sense of what you do, and a way to leave a note.",
    body: [
      "Plumber sites usually bury the useful bits: weekday hours on one page, a Saturday note on another, and a drain-cleaning price that a customer cannot find from a phone in the dark. A chat assistant built from the site can repeat only what you published. If the page does not list a fee, it should say so instead of inventing one.",
      "The questions that show up after close are repetitive. Are you open Sunday? Do you clear drains? Can someone come tomorrow? Is there a person to talk to? Those are answerable when the site says them, and they are message-taking when it does not. The assistant does not dispatch a truck and does not confirm a time slot.",
      "Owners in a service trade already know the missed question is not always a missed call. It is someone who found the site, could not tell if you cover their problem, and left. The chat sits on the site you already have. You paste the address, see the assistant, and decide if it belongs on the page.",
    ],
    angles: [
      "Leak and water-heater notes are the ones people send late. The useful reply is the hours you posted, the services you listed, and a message with their name, a number, and what is going on.",
      "Drain questions are a good test of the assistant. If the site lists a drain-cleaning price, it can say that price. If it does not, the honest reply is that the price is not on the site.",
      "Weekend coverage is easy to get wrong in a hurry. The assistant should follow the hours page, including a Sunday close, and should not imply a crew is rolling because a customer asked nicely.",
      "A request for a person is not a failure. The assistant offers to take a message so the shop can call back when someone is actually there.",
    ],
    faqs: (city) => [
      {
        q: `What do ${city.name} customers ask a plumber after hours?`,
        a: `They ask if you are open, whether you handle leaks, drains, or water heaters, and how to request a visit in ${city.name}. The assistant answers from your website and takes a message when the site does not say.`,
      },
      {
        q: "Will it quote a price that is not on my site?",
        a: "No. It uses what your pages already say. If a fee is not published, it says so and offers to take a message instead of guessing.",
      },
      {
        q: "Can it book the job itself?",
        a: "It can pass a visit request along. It does not confirm a time, and it does not tell a customer a technician is on the way.",
      },
      {
        q: "How do I see one on my own site?",
        a: "Paste your website address on the Deploy page. A preview is ready in about 2 minutes. Keep It is $49 to set up and $29 a month.",
      },
    ],
  },
  {
    slug: "dentist",
    name: "dentist",
    titleNoun: "dental office",
    demoId: "dentist",
    demoName: "Cedar Bench Dental",
    h1: (city) => `After-hours dental office questions in ${city.name}`,
    title: (city) => `After-hours dental questions in ${city.name}, ${city.state} | Deploy in 2 Minutes`,
    description: (city) => `A ${city.name} dental office can answer after-hours questions about hours, cleanings, and new-patient requests from its own website. The assistant is ready in about 2 minutes.`,
    lead: "Dental offices close while people are still deciding about a cleaning, a chipped tooth, or whether you see new patients. The night question is usually simple, and the site often already has the answer.",
    body: [
      "A dental website lists hours, the kinds of visits you offer, and how a new patient should get in touch. It rarely lists a fee for every procedure, and it should not. A chat assistant that only repeats the site will give the hours and the visit types, and it will refuse to invent a price for a crown or a cleaning.",
      "Patients also ask whether they can book in the chat. The honest pattern is a request, not a confirmed chair time. The assistant can collect a name, a number, and what the visit is about so the office can follow up when the desk is open. It does not pretend to be the dentist, and it does not give treatment advice.",
      "Front desks in a small practice already spend the first hour of the day on the same handful of questions. Putting those answers on the site, in a chat that will not wander past the page, covers the hours the office is dark. You can see it on your own pages before you put it anywhere public.",
    ],
    angles: [
      "New-patient questions are the evening classic: do you see new patients, what should I bring, and when are you open. If the site says it, the assistant can say it back.",
      "Insurance and fee questions are where guessing does harm. If the page does not list a plan or a price, the assistant says it does not have that and offers a message.",
      "A toothache note after close needs a person, not a diagnosis. The assistant takes the message and does not tell the patient what the tooth is.",
      "Saturday hours are easy to misstate. The assistant follows the hours you published, including the days you are closed.",
    ],
    faqs: (city) => [
      {
        q: `What do people ask a ${city.name} dental office at night?`,
        a: `Hours, whether you see new patients, what kinds of visits you list, and how to request one. The assistant answers from the ${city.name} practice's own site.`,
      },
      {
        q: "Will it invent a fee for a cleaning or a crown?",
        a: "No. If the fee is not on your website, it says so and offers to take a message.",
      },
      {
        q: "Can it confirm an appointment?",
        a: "It can take a request for the office. It cannot confirm a chair time or give dental advice.",
      },
      {
        q: "What does it cost to put this on my site?",
        a: "Keep It is $49 to set up and $29 a month. You paste your website address and see a preview in about 2 minutes.",
      },
    ],
  },
  {
    slug: "med-spa",
    name: "med spa",
    titleNoun: "med spa",
    demoId: "med-spa",
    demoName: "North Window Med Spa",
    h1: (city) => `After-hours med spa questions in ${city.name}`,
    title: (city) => `After-hours med spa questions in ${city.name}, ${city.state} | Deploy in 2 Minutes`,
    description: (city) => `Med spa visitors in ${city.name} ask about hours, facials, and consults after the desk closes. A chat assistant answers from your site and takes a message when a price is not listed.`,
    lead: "Med spa sites get their traffic in the evening, when someone is comparing a facial or a consult and the front desk is already gone. The useful reply is hours, what you list, and how to leave a request.",
    body: [
      "A med spa menu is full of names a visitor only half understands. The assistant should stick to the services and hours on the site. Treatment prices that are not published stay unpublished. If a consult is how you talk about price, the chat can say that and take a request. It should not recommend a treatment or promise a result.",
      "Booking language matters here. Visitors ask to be 'squeezed in' after close. The assistant can pass a consult request. It cannot hold a room or confirm a time that a coordinator has not set. That keeps the night message useful without inventing a schedule.",
      "The same site that explains your menu can answer the repeat questions. You do not rebuild the page. You paste the address, watch the assistant answer from what is already there, and put a small snippet on the site if you want it live.",
    ],
    angles: [
      "Facial and consult questions dominate after dinner. The assistant names the services you listed and stops there.",
      "A visitor who asks for a price that is not on the menu should hear that the price is not listed, then get an offer to leave a message.",
      "Anything that sounds like medical advice is out of scope. The chat points back to a consult request with the team.",
      "Closed days should match the page. If you are dark early in the week, the assistant says so instead of offering a Monday visit.",
    ],
    faqs: (city) => [
      {
        q: `What do ${city.name} visitors ask a med spa after close?`,
        a: `They ask hours, which services you list, and how to request a consult in ${city.name}. Answers come from your website, not from a guessed menu.`,
      },
      {
        q: "Will it recommend a treatment?",
        a: "No. It repeats the services on your site and offers to take a consult request. It does not give medical advice or promise a result.",
      },
      {
        q: "What if my prices are only discussed in person?",
        a: "Then the assistant says the price is not on the site and offers to take a message. It does not fill in a number.",
      },
      {
        q: "How fast can I see it on my own pages?",
        a: "About 2 minutes after you paste your website address. Keep It is $49 to set up and $29 a month.",
      },
    ],
  },
  {
    slug: "hvac",
    name: "HVAC",
    titleNoun: "HVAC shop",
    demoId: "hvac",
    demoName: "Clearview Heating & Air",
    h1: (city) => `After-hours HVAC questions in ${city.name}`,
    title: (city) => `After-hours HVAC questions in ${city.name}, ${city.state} | Deploy in 2 Minutes`,
    description: (city) => `When the air or the heat quits in ${city.name} after your HVAC shop is closed, a website chat assistant can share your hours and services and take a message. Ready in about 2 minutes.`,
    lead: "No heat and no cooling are the questions that arrive when the office is empty. The person on the site wants to know if you do that work, when you are open, and how to leave a note tonight.",
    body: [
      "HVAC sites list repair, maintenance, and sometimes a maintenance price, then a phone number that rings out after 5. A chat assistant can give the hours and the services that are actually on the page. A maintenance price that you published can be repeated. A repair price that you did not publish must not be invented, especially when someone is uncomfortable and ready to believe a number.",
      "Dispatch is the line the assistant must not cross. It can take a no-heat or no-cool message with a name and a callback number. It cannot tell the customer a technician is scheduled, and it cannot diagnose the equipment from a sentence in chat. The team does that when they are in.",
      "Seasonal rushes make the same five questions louder. The assistant does not get tired of hours, maintenance visits, and 'do you work on my system.' It only knows what the site says. You can preview that on your own URL before anyone else sees it.",
    ],
    angles: [
      "A no-cool evening message should get your posted hours, whether repair is a listed service, and a way to leave a callback. It should not get a made-up arrival window.",
      "Maintenance-plan questions are safe when the page describes the plan. If the page only says you offer maintenance, the assistant should not add visits, filters, or prices you did not write.",
      "Thermostat and furnace wording should match your services list. If you do not list a brand or a system type, the assistant does not claim it.",
      "Asking for a person on a cold night is reasonable. The assistant takes the message and stops.",
    ],
    faqs: (city) => [
      {
        q: `What do ${city.name} customers ask an HVAC shop after hours?`,
        a: `They ask if you repair heating or cooling, what your hours are, and how to leave a no-heat or no-cool message in ${city.name}. The assistant answers from your site.`,
      },
      {
        q: "Will it promise a technician tonight?",
        a: "No. It can take a message. It cannot dispatch anyone or confirm an arrival.",
      },
      {
        q: "Can it quote a repair that is not priced on the site?",
        a: "No. It can repeat a price you published, such as a maintenance visit if that figure is on the page. It will not invent a repair price.",
      },
      {
        q: "How do I try this on my website?",
        a: "Paste the address on the Deploy page. The preview takes about 2 minutes. Keep It is $49 to set up and $29 a month.",
      },
    ],
  },
  {
    slug: "law-office",
    name: "law office",
    titleNoun: "law office",
    demoId: "law-office",
    demoName: "Marlowe Pine Law Office",
    h1: (city) => `After-hours law office questions in ${city.name}`,
    title: (city) => `After-hours law office questions in ${city.name}, ${city.state} | Deploy in 2 Minutes`,
    description: (city) => `A ${city.name} law office can answer after-hours questions about hours and consult requests from its own site. The chat does not give legal advice. Preview it in about 2 minutes.`,
    lead: "People look up a law office at night, often with a deadline on their mind. They want hours, the kinds of matters you list, and a way to ask for a consult. They should not get legal advice from a chat window.",
    body: [
      "A small firm's site names practice areas, office hours, and how to request a conversation. That is enough for a chat assistant to be useful and not enough for it to practice law. If someone describes a dispute and asks what they should do, the assistant says it cannot advise them and offers to take a consult request. Fees that are not on the site stay off the site.",
      "Confirming a meeting is the other trap. The chat can record that someone wants to talk about an estate plan, a contract, or a family-law consult you already list. It cannot put them on the calendar or tell them an attorney will call at a specific time. The office does that.",
      "After-hours coverage here is about not leaving the site silent, and about not letting the site overtalk. You can see the assistant answer from your own pages, in about 2 minutes, before you add it.",
    ],
    angles: [
      "Estate-planning questions at night are usually 'do you do this, and how do I ask for a consult.' The assistant stays inside the practice areas you published.",
      "Contract and small-business questions should not turn into a document review in the chat. A request for the office is the whole reply when the site does not answer the substance.",
      "Family-law notes need extra care. The assistant does not take sides, does not predict an outcome, and does not collect a story it does not need. Name, number, and the kind of consult are enough.",
      "A caller who asks for a person gets a message path, not a lecture and not a fee you never published.",
    ],
    faqs: (city) => [
      {
        q: `What can a chat answer for a ${city.name} law office after hours?`,
        a: `Hours, the matters your site already lists, and how to request a consult in ${city.name}. It does not give legal advice.`,
      },
      {
        q: "Will it tell a visitor what to do about their case?",
        a: "No. It offers to take a message for the office. Advice stays with the attorneys.",
      },
      {
        q: "Can it quote a fee?",
        a: "Only if that fee is on your website. Otherwise it says the fee is not listed and offers to take a message.",
      },
      {
        q: "How does a firm see it before adding it to the site?",
        a: "Paste your website address. The preview is ready in about 2 minutes. Keep It is $49 to set up and $29 a month.",
      },
    ],
  },
  {
    slug: "auto-repair",
    name: "auto repair",
    titleNoun: "auto repair shop",
    demoId: "auto-repair",
    demoName: "Red Oak Auto Repair",
    h1: (city) => `After-hours auto repair questions in ${city.name}`,
    title: (city) => `After-hours auto repair questions in ${city.name}, ${city.state} | Deploy in 2 Minutes`,
    description: (city) => `Drivers in ${city.name} ask about hours, oil changes, and brakes after the garage is closed. A website chat assistant answers from your site and takes a message. Live in about 2 minutes.`,
    lead: "A check-engine light and a grinding brake do not care that the garage closed at 6. The driver on your site wants hours, whether you do that work, and a way to ask for a look tomorrow.",
    body: [
      "Auto repair pages often list oil changes, brakes, batteries, and diagnostics, sometimes with one or two prices and a yard full of jobs that are quoted only after someone sees the car. The assistant can repeat the priced items and the service list. It should not invent a brake price, a battery price, or a diagnosis from a sentence like 'it makes a noise.'",
      "Shops get asked to 'hold a spot' in the chat. The assistant can take a request with a name, a number, and the kind of visit. It cannot promise a bay, a loaner, or a same-day finish. Those are decisions for the people in the shop.",
      "The night question is usually one the website already answers badly, because it is buried under a photo of a lift. A chat that stays on the page lets the driver get the hours and leave a note. You paste your address and see that behavior on your own site in about 2 minutes.",
    ],
    angles: [
      "Oil-change questions are the easy grounded case. If the site lists a price, the assistant can say it. If it lists the service and no price, it says the price is not on the site.",
      "Brake and noise questions should become a diagnostic request, not a guess about pads, rotors, or cost.",
      "Battery and no-start notes after close get the hours and a message path. The assistant does not tell the driver to buy a part.",
      "A driver who asks for a person gets the shop's published contact path and a message. The example chats on this site do not call or email anyone.",
    ],
    faqs: (city) => [
      {
        q: `What do ${city.name} drivers ask a garage after close?`,
        a: `Hours, whether you list oil changes, brakes, batteries, or diagnostics, and how to request a visit in ${city.name}. The assistant uses your website as the source.`,
      },
      {
        q: "Will it diagnose a noise or a warning light?",
        a: "No. It can take a request for a diagnostic visit. It will not guess the fault or a repair price that is not on your site.",
      },
      {
        q: "Can it promise my car will be done tomorrow?",
        a: "No. It passes a request to the shop. It does not hold a bay or confirm a finish time.",
      },
      {
        q: "What does setup cost?",
        a: "Keep It is $49 to set up and $29 a month. Paste your website address and the preview is ready in about 2 minutes.",
      },
    ],
  },
];

export function pagePath(industry, city) {
  return `/ai-receptionist/${industry.slug}/${city.slug}/`;
}

export function canonicalUrl(industry, city) {
  return `https://firstdeploy.ai${pagePath(industry, city)}`;
}
