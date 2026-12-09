// The design's 48 scenes (specs/Harness Build.dc.html, window.OM_SCENES): name, seconds, what happens.
export const SCENES = [
 {
  "name": "Site",
  "dur": 15,
  "desc": "Close on the site sign and dirt, then pull back as the pit outline and dimensions draw on",
  "nat": 4
 },
 {
  "name": "Shoring",
  "dur": 5,
  "desc": "Sheet piles are lowered and driven around the outline"
 },
 {
  "name": "Excavate",
  "dur": 4,
  "desc": "The pit is dug out; walers and rakers brace the walls"
 },
 {
  "name": "Protocol",
  "dur": 3.5,
  "desc": "Nine footing strips pour, one per BackendProtocol operation"
 },
 {
  "name": "Backends",
  "dur": 17,
  "desc": "The five backends in turn: AgentSandbox, StateBackend, BoardBackend, VectorBackend, StoreBackend"
 },
 {
  "name": "Composite",
  "dur": 4.5,
  "desc": "The core rises, takes four checks, routes to every backend, and the ring closes"
 },
 {
  "name": "Foundation",
  "dur": 2.5,
  "desc": "A breath on the finished foundation"
 },
 {
  "name": "Gate",
  "dur": 3.5,
  "desc": "Floor 1 lands: turnstile gates (permissions) and policy boards"
 },
 {
  "name": "Middleware",
  "dur": 3.5,
  "desc": "Floor 2 lands: a service loop wraps the core, with retry, timeout and error modules"
 },
 {
  "name": "Tools",
  "dur": 3.5,
  "desc": "Floor 3 lands: tool benches and a code interpreter behind glass"
 },
 {
  "name": "Knowledge",
  "dur": 3.5,
  "desc": "Floor 4 lands: skill shelves fill and a RAG drawer slides out"
 },
 {
  "name": "Profile",
  "dur": 3.5,
  "desc": "Floor 5 lands: the profile blueprint draws on and the system message board rises"
 },
 {
  "name": "Agents",
  "dur": 4,
  "desc": "Floor 6 lands: desk pods and supervisor stations wait for the teams"
 },
 {
  "name": "Comms",
  "dur": 4.5,
  "desc": "The roof lands: Agent Protocol server, A2A masts, and the event-stream riser"
 },
 {
  "name": "Office",
  "dur": 4,
  "desc": "Pull back on the finished agent office with every floor labeled; scroll hands off to autoplay here"
 },
 {
  "name": "Clean",
  "dur": 3.5,
  "desc": "Test. Plays on its own: rakers out, pit backfilled, pile heads cut, dirt cleared"
 },
 {
  "name": "Land",
  "dur": 5.5,
  "desc": "Evaluate. Lawn, road, plaza and trees drop in, in color; traces, the tuning loop and the fine-tuning playground (2s longer than the design's, for the third)"
 },
 {
  "name": "Facade",
  "dur": 4,
  "desc": "Harden. Glass goes on floor by floor; entrance canopy and roof sign"
 },
 {
  "name": "Trucks",
  "dur": 3.5,
  "desc": "Deploy. Two moving trucks drive in and back up to the plaza"
 },
 {
  "name": "MoveIn",
  "dur": 6,
  "desc": "Production. Cloud agents walk in carrying boxes and fill the top-floor desks"
 },
 {
  "name": "Open",
  "dur": 4.5,
  "desc": "NOW OPEN banner, the sign lights, the trucks leave, front view settles; scrolling picks up again after"
 },
 {
  "name": "Recede",
  "dur": 4,
  "desc": "Quantlay. The office steps back; a new site grid and survey oval appear in front"
 },
 {
  "name": "Piles",
  "dur": 5,
  "desc": "quantlay-infra. Sheet piles around the bowl (k3s-ha + Flux); the crane goes up (BuildKit + ARC)"
 },
 {
  "name": "Dig",
  "dur": 4.5,
  "desc": "Quantmodel. The bowl is dug, the field poured and lined, then the 22 players and their coupling"
 },
 {
  "name": "Scaffold",
  "dur": 7.5,
  "desc": "Four scaffold rings rise one after another: build the world, its dynamics, propagate, predict"
 },
 {
  "name": "Towers",
  "dur": 3.5,
  "desc": "The bus. The crane lowers the stand tier by tier (populations); light towers rise (live conditions)"
 },
 {
  "name": "Desk",
  "dur": 4,
  "desc": "The press box (quantlay-agent) goes on the top tier and the QUANTLAY scoreboard rises"
 },
 {
  "name": "Wired",
  "dur": 3.5,
  "desc": "A link arcs from the office roof to the press box (model gateway); events pulse across; scroll hands off to autoplay after"
 },
 {
  "name": "Strike",
  "dur": 3.5,
  "desc": "Test. The crane comes down, dirt clears, pile heads are cut, the grid fades"
 },
 {
  "name": "Bowl",
  "dur": 5,
  "desc": "Attest. Seating rings sweep in and strike the scaffold, the facade rises, the field takes its colors"
 },
 {
  "name": "Lot",
  "dur": 5,
  "desc": "Promote. The access road and parking lot go in, trees and lamps, cars drive in and park"
 },
 {
  "name": "Gates",
  "dur": 5,
  "desc": "Production. Readers walk from their cars to the gates, agents cross from the office, the stands fill"
 },
 {
  "name": "Kickoff",
  "dur": 5.5,
  "desc": "The lights come on, the scoreboard reads DEN · KC, the ball is kicked off; scrolling picks up again after"
 },
 {
  "name": "Campus",
  "dur": 4.5,
  "desc": "Axis Learning. The camera swings round; the office and stadium recede small; a road, drive and survey for the campus"
 },
 {
  "name": "Rows",
  "dur": 3.5,
  "desc": "The slab pours in eight household rows, then row-level security lines divide them"
 },
 {
  "name": "Explore",
  "dur": 3,
  "desc": "Explore (K–5): walls spring up, barrel vaults drop on bouncy springs, round windows pop"
 },
 {
  "name": "Build",
  "dur": 3,
  "desc": "Build (6–8): modules stack like blocks, then window bands"
 },
 {
  "name": "Focus",
  "dur": 3.5,
  "desc": "Focus (9–12): the tower rises calmly, fins slide up, the crown lands"
 },
 {
  "name": "Week",
  "dur": 3,
  "desc": "The week strip: a pergola of seven bays, the days light in turn"
 },
 {
  "name": "Guides",
  "dur": 3.5,
  "desc": "A photo drops in and becomes a stack of guide sheets; a link arcs from the harness"
 },
 {
  "name": "Garden",
  "dur": 3,
  "desc": "Progress: planters fill and grow; streak stones appear one by one"
 },
 {
  "name": "Finish",
  "dur": 4.5,
  "desc": "Plays on its own: the Axis palette washes in, lawn, trees, the sign on the tower"
 },
 {
  "name": "Arrive",
  "dur": 6,
  "desc": "The school bus arrives; students walk to the Explore, Build and Focus doors"
 },
 {
  "name": "Review",
  "dur": 4.5,
  "desc": "A GOT IT sticker stamps on the tower; the bus leaves; scrolling picks up again after"
 },
 {
  "name": "Lookout",
  "dur": 24.5,
  "desc": "MyLiveResi.app, coming soon. Crane over the estate to a new site and its coming-soon board; the core rises with its evidence; three decks ride up as rows and open toward their sites; dotted sightlines; the Ask deck, four facet columns, roof, glass and agent"
 },
 {
  "name": "Cobalt",
  "dur": 15,
  "desc": "Plays on its own: Editorial Cobalt washes in with the plaza, lamps and sign; recruiters arrive and ask; the agent answers with evidence; pull back over all four sites"
 },
 {
  "name": "Estate",
  "dur": 20.5,
  "desc": "Estate console. The camera finds a utility yard; trenches run to every site with a meter at each; twelve service cabinets; the console building rises; the gate"
 },
 {
  "name": "Map",
  "dur": 13,
  "desc": "Plays on its own: the console palette washes in; the camera cranes to plan; the estate becomes the console map; Open the estate console"
 }
];
