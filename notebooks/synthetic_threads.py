"""Made-up conversation threads about the live résumé, for testing the retrieval lab (022). None of this is real:
the people, dates, numbers and preferences are invented. Each turn carries the topic it belongs to, so the lab knows
exactly where each thread changes topic, and planted facts make memory questions with known answers.

  recruiter-week   a recruiter's long-running session with Ask over a week, wandering across topics and back
  quantlay-fan     a visitor who only asks about Quantlay (a distractor for the recruiter's Quantlay stretch)
  owner-landing    the owner's design session on the landing page
"""

import numpy as np

from frenet_lab import Passage, Question

V, A, O = "Visitor", "Ask", "Owner"

THREADS = {
    "recruiter-week": [
        ("intro", V, "Hi, I'm Dana from Northfield Robotics. I found Leo's live résumé through a referral. What does Leo actually do?"),
        ("intro", A, "Leo is an applied AI engineer. He carries one engagement through the whole system: model adaptation, the agent harness, platform operations, the interface and the positioning."),
        ("intro", V, "So is this site itself one of the projects, or just a portfolio?"),
        ("intro", A, "Both. The site is a working build: each plot on the site plan is a real system, and scrolling builds it from the ground up, with the decisions behind each layer."),
        ("harness", V, "Start with the harness. What is it, in plain terms?"),
        ("harness", A, "The harness is where the agents run: versioned agent records, one builder that assembles each agent from capabilities in a fixed order, and an agent server that serves them over Agent Protocol and A2A."),
        ("harness", V, "How do the agents store files? Is there a database underneath?"),
        ("harness", A, "Every file goes through one class, HarnessBackend, a composite backend that checks path, mount and size before routing to the mount: thread state, the Postgres store, a vector library or a team sandbox."),
        ("harness", V, "Can an agent's sandbox reach the internet?"),
        ("harness", A, "No. The sandboxes have no egress at all; only the agent server reaches them on their ports, and a command cut off mid-run is never run twice."),
        ("harness", V, "What happens when a tool fails halfway through a run?"),
        ("harness", A, "The tool's error goes back to the model as an answer, read-only tools retry transient failures, and a pinned model falls back across the fleet when its endpoint times out."),
        ("quantlay", V, "Different topic. What's Quantlay?"),
        ("quantlay", A, "Quantlay is a football forecasting platform at quantlay.world, built on the same cluster as the harness."),
        ("quantlay", V, "How does it make a forecast for a game?"),
        ("quantlay", A, "A joint model of all 22 players on the field; each game is simulated as 8,192 paths, and calibration enters once, at the end."),
        ("quantlay", V, "Does it give betting advice?"),
        ("quantlay", A, "No. It shows forecasts and the reasons behind them; recommending wagers isn't something the reader agents do."),
        ("logistics", V, "Quick logistics on my side: the role is on our platform team in Raleigh."),
        ("logistics", A, "Noted. For anything about Leo's availability or relocation, it's best to ask Leo directly."),
        ("logistics", V, "We're hybrid, three days a week in the office, and we'd want someone to start on January 12."),
        ("logistics", A, "Thanks, I'll keep that in this conversation. Leo can confirm start dates himself."),
        ("axis", V, "My kids are in middle school. What's Axis Learning?"),
        ("axis", A, "Axis Learning makes a weekly study guide: a grown-up photographs the week's schoolwork and the household's own model writes the guide."),
        ("axis", V, "How many photos can a parent upload for one guide?"),
        ("axis", A, "Up to six photos per guide, sent as one request, so the model reads the whole week in one call."),
        ("axis", V, "Who checks the guide before the kid sees it?"),
        ("axis", A, "The parent reviews it live and can add stickers before it goes back to the child."),
        ("harness-office", V, "Back to the harness for a second. On the site it's drawn as a building. Why a building?"),
        ("harness-office", A, "The harness is the building: one building, many occupants. Backends are the foundation, agents work on the floors above, and one builder ties every floor together."),
        ("harness-office", V, "Which class is that builder, exactly?"),
        ("harness-office", A, "AgentBuilder. It folds each capability into every agent in the order of standard(): approvals, middleware, tools, knowledge, memory and the rest."),
        ("harness-office", V, "And what sits on the roof of the building?"),
        ("harness-office", A, "The roof is how the world reaches the agents: the Agent Protocol server with one stream per run, the A2A server with one card, and event streaming."),
        ("salary", V, "Our budget for the role is around $185k base. Is that in Leo's range?"),
        ("salary", A, "Compensation and availability are best discussed with Leo directly; I don't have his preferences."),
        ("salary", V, "Fair. Is he open to new roles at all?"),
        ("salary", A, "That's a question for Leo himself; the contact details are in the header of the site."),
        ("myliveresi", V, "What is MyLiveResi.app? It says coming soon."),
        ("myliveresi", A, "MyLiveResi is a product for live résumés built from a person's real work: live sites, repos, uploads and recordings."),
        ("myliveresi", V, "How would a recruiter trust what it says?"),
        ("myliveresi", A, "Every claim carries an evidence ID, and the agent answers recruiters only from claims it can point to."),
        ("estate", V, "Last one: the estate console. What does a platform engineer see there?"),
        ("estate", A, "The estate console is the platform engineer's view of everything: it reads from Flux, k3s and GitHub, and writes only through pull requests."),
        ("estate", V, "So it can't change the cluster directly?"),
        ("estate", A, "Right, it is read-only by default; every change shows a dry run and needs a change ticket before it merges."),
        ("wrapup", V, "Thanks, this was really helpful. I'll reach out to Leo by email this week."),
        ("wrapup", A, "Glad it helped. Leo's email and phone are at the top of the page."),
    ],
    "quantlay-fan": [
        ("quantlay", V, "I follow the NFL a lot. How is Quantlay different from the betting sites?"),
        ("quantlay", A, "Quantlay forecasts games and explains them; it doesn't sell picks or price bets."),
        ("quantlay", V, "Where does the data come from?"),
        ("quantlay", A, "Play-by-play and roster data feed a joint model of the players; the forecasts are rebuilt each week."),
        ("quantlay", V, "How does it handle a quarterback who's injured on game day?"),
        ("quantlay", A, "Availability is part of the model: a player who doesn't play gets no share of the volume in that game."),
        ("quantlay", V, "Is calibration done per player or for the whole game?"),
        ("quantlay", A, "For the whole game: calibration enters once, at the end of the simulation, not player by player."),
        ("quantlay", V, "Can I ask it questions about a specific game?"),
        ("quantlay", A, "Yes, Ask Quantlay, the Desk, answers questions about a game from the forecast and its reasons."),
        ("quantlay", V, "What does the week board show?"),
        ("quantlay", A, "The week board lists every game with its likely score and the players to watch, frozen before kickoff."),
        ("quantlay", V, "Does it ever change a forecast after kickoff?"),
        ("quantlay", A, "Live forecasts update during the game from the play-by-play; the pregame forecast stays as it was frozen."),
    ],
    "owner-landing": [
        ("landing-purpose", O, "When people land on the page it's not clear what the purpose is. Is it a website?"),
        ("landing-purpose", A, "It is a website, but its main job is showing what was built underneath the veil: what, how, and why each decision was made."),
        ("landing-purpose", O, "Then the line under the headline should say that."),
        ("landing-purpose", A, "New line: a résumé that shows its work: the five things I built, how each works, and why I made the calls."),
        ("landing-blue", O, "Remove the blue shadows on the site plan, that's prime real estate for communication. Keep the sign."),
        ("landing-blue", A, "The pale blue washes under the plots are gone; the outlines, labels and the sign stay."),
        ("landing-office", O, "The agent office caption doesn't make sense. The harness is the building, it can't run through every floor."),
        ("landing-office", A, "New caption: one building, many occupants: one builder ties every floor together."),
        ("landing-chat", O, "Hide the chat button while the story animates, and remove it on the harness case page."),
        ("landing-chat", A, "Ask now steps aside while the page moves and comes back after half a second of rest; the harness case page has no Ask button."),
        ("landing-text", O, "Only change text, nothing else, when you update the harness captions."),
        ("landing-text", A, "Understood: the captions and labels change, the animation and geometry stay exactly as they are."),
    ],
}

Q = Question
R, F, W = "thread:recruiter-week", "thread:quantlay-fan", "thread:owner-landing"
THREAD_QUESTIONS = [
    # (question, expected documents, answer phrase, the thread the question is asked in)
    (Q("When did the recruiter say they want the new hire to start?", (R,), "January 12"), R),
    (Q("Which city is the recruiter's platform team in?", (R,), "Raleigh"), R),
    (Q("How many days a week in the office is the role?", (R,), "three days a week"), R),
    (Q("What budget did the recruiter mention for the role?", (R,), "$185k"), R),
    (Q("Can the agents' sandboxes reach the internet?", (R,), "no egress"), R),
    (Q("How many paths is each game simulated as?", (R,), "8,192"), R),
    (Q("How many photos can a parent upload for one study guide?", (R,), "six photos"), R),
    (Q("Which class ties every floor of the harness building together?", (R, "docs/AGENTS.md"), "AgentBuilder"), R),
    (Q("Can the estate console change the cluster directly?", (R,), "read-only by default"), R),
    (Q("How would a recruiter trust what MyLiveResi says?", (R,), "evidence ID"), R),
    (Q("Is Quantlay's calibration done per player or for the whole game?", (F, R), "calibration enters once"), F),
    (Q("What happens to a quarterback who is ruled out on game day?", (F,), "no share of the volume"), F),
    (Q("Why did the owner want the blue shadows removed?", (W,), "prime real estate"), W),
    (Q("What caption did the owner settle on for the agent office?", (W, R), "many occupants"), W),
    (Q("What should change when the harness captions are updated?", (W,), "Only change text"), W),
]


D = "docs/"
# Follow-ups asked in the middle of recruiter-week, right after turn `at`: vague on purpose ('it', 'those', 'that'),
# so only the conversation says what they mean; the answers are in the harness docs.
FOLLOW_UPS = [
    (7, Q("What's the size limit on those writes?", (D + "BACKEND.md",), "128 KiB")),
    (7, Q("Which of those can never lose a file?", (D + "BACKEND.md",), "never loses a file")),
    (9, Q("How does it make sure a command isn't run twice?", (D + "BACKEND.md",), "not run a second time")),
    (11, Q("How many times does it retry?", (D + "MIDDLEWARE.md",), "twice with backoff")),
    (11, Q("And if the endpoint keeps timing out?", (D + "MIDDLEWARE.md",), "five minutes")),
    (5, Q("Can an agent change its own record later?", (D + "AGENTS.md",), "immutable")),
    (31, Q("Where is that order defined?", (D + "AGENTS.md",), "standard()")),
    (31, Q("How do they hand work to each other?", (D + "AGENTS.md", D + "AGENT_TOOLS.md"), "wake_agent")),
    (33, Q("How does it hear that a pull request merged?", (D + "EVENTS.md",), "github.pull_request.merged")),
    (45, Q("Is that approval per tool call?", (D + "MIDDLEWARE.md", D + "AGENT_TOOLS.md"), "request_change")),
]


# A harder thread for the SVD comparison (kept apart from THREADS so sections 9 and 10 don't change): four topics
# that interleave, come back in other words ('code boxes' for sandboxes, 'the football model' for Quantlay), and
# terse answers that only make sense next to their question ('Six hours.', 'Per game.').
HARD_THREADS = {
    "interleaved": [
        ("sandbox", V, "I want to understand how code actually runs for the agents."),
        ("sandbox", A, "Each team works in its own sandbox, claimed from a warm pool the first time a run needs one."),
        ("sandbox", V, "Can those boxes call out to the web?"),
        ("sandbox", A, "No. There's no egress at all; only the agent server can reach them."),
        ("football", V, "Switching gears: how many simulations go into one football forecast?"),
        ("football", A, "Eight thousand one hundred ninety-two, for each game."),
        ("football", V, "Per player or per game?"),
        ("football", A, "Per game. Calibration happens once, at the end."),
        ("sandbox", V, "Back to the code boxes: what if a command dies halfway and the call is retried?"),
        ("sandbox", A, "It isn't repeated. The result is recorded before the reply, so a retry gets the recorded result."),
        ("memory", V, "Where do agents keep what they learn between conversations?"),
        ("memory", A, "In the store, under memory mounts scoped by person, agent and team."),
        ("memory", V, "Can they wipe those?"),
        ("memory", A, "No. Durable mounts keep every file; only the thread's own scratch space can be deleted."),
        ("homework", V, "Different thing, my daughter's homework. How does the weekly guide get made?"),
        ("homework", A, "A parent photographs the week's work and the household model writes the guide."),
        ("homework", V, "Is there a cap?"),
        ("homework", A, "Six pictures per guide, read in one call."),
        ("football", V, "The forecasts again: does an injured starter still get touches?"),
        ("football", A, "No. A player who won't play gets nothing in that game."),
        ("sandbox", V, "And the boxes, how much disk do they get?"),
        ("sandbox", A, "Four gigabytes of workspace and a quarter gigabyte of temp space; the pod is capped at five."),
        ("memory", V, "If two agents on the same team write notes, do they see each other's?"),
        ("memory", A, "Yes. The team scope is shared: the whole team reads and writes it."),
        ("homework", V, "Who looks over the guide before my kid sees it?"),
        ("homework", A, "You do. You review it live and can add stickers."),
        ("football", V, "One more on football: is there a live version during games?"),
        ("football", A, "Yes. Live forecasts update from the play-by-play; the pregame one stays frozen."),
        ("memory", V, "Last memory thing: can an agent rewrite the organization's policy notes?"),
        ("memory", A, "No. Those are read-only for agents; people write them."),
        ("sandbox", V, "How long does a team keep the same box?"),
        ("sandbox", A, "Six hours. The claim is pinned to the window the run started in."),
    ],
}
ALL_THREADS = {**THREADS, **HARD_THREADS}

I_ = "thread:interleaved"
# Memory questions about the interleaved thread, asked at its end: paraphrased, so the answer turn shares few words
HARD_MEMORY = [
    (Q("How many simulated paths per game does the football model run?", (I_,), "Eight thousand"), I_),
    (Q("Can the sandboxes reach the internet?", (I_,), "no egress"), I_),
    (Q("How long does a team keep its sandbox?", (I_,), "Six hours"), I_),
    (Q("How much storage does a sandbox get?", (I_,), "Four gigabytes"), I_),
    (Q("Do agents on one team share their notes?", (I_,), "team scope is shared"), I_),
    (Q("Can an agent delete what it has stored?", (I_,), "Durable mounts keep every file"), I_),
    (Q("How many photos go into one study guide?", (I_,), "Six pictures"), I_),
    (Q("Who reviews the study guide?", (I_,), "You review it live"), I_),
    (Q("Does an injured player still get the ball in the forecast?", (I_,), "gets nothing in that game"), I_),
    (Q("Is the football model calibrated per player?", (I_,), "Calibration happens once"), I_),
    (Q("Can agents change the organization's policies?", (I_,), "read-only for agents"), I_),
]
# Vague follow-ups in the interleaved thread, (thread, asked after turn, question); answers in the harness docs
HARD_FOLLOW_UPS = [
    ("interleaved", 3, Q("Then how do they get code from GitHub?", (D + "BACKEND.md", D + "AGENT_TOOLS.md"), "fetch_repository")),
    ("interleaved", 9, Q("Where is that record kept?", (D + "BACKEND.md",), ".harness/runs")),
    ("interleaved", 13, Q("And how big can a file there be?", (D + "BACKEND.md",), "128 KiB")),
    ("interleaved", 23, Q("Which setting names the team?", (D + "AGENTS.md",), "memory_team")),
    ("interleaved", 29, Q("So how do people write them?", (D + "AGENTS.md",), "store API")),
    ("interleaved", 31, Q("What if a run crosses into the next window?", (D + "BACKEND.md",), "keeps its files")),
]


# ---------------------------------------------------------------- resonance test conversations (§12)
# Each is a list of exchanges (user message, response); rhythms are planted so the method can be checked.

_GOOD = [  # harness questions with their right answers
    ("Can the sandboxes reach the internet?", "No. The sandboxes have no egress; only the agent server reaches them."),
    ("How big can a file an agent writes be?", "A file the model writes is limited to 128 KiB, except Deep Agents' own offloads."),
    ("What happens if a command is cut off and retried?", "It isn't run again: the recorded result is returned for the same call."),
    ("Which mounts are read-only?", "Policies, the organization's skills, project memory, libraries, traces and issues are read-only."),
    ("How long does a team keep its sandbox?", "Six hours: the claim is pinned to the window the run started in."),
    ("How does a sandbox get a repository?", "fetch_repository downloads the archive in the server and unpacks it in the workspace."),
    ("What does the path check refuse?", "Relative paths, '.' or '..' segments, NUL, backslashes and paths over 512 characters."),
    ("Can an agent delete files in its memory?", "No. Durable mounts never lose a file; only the thread's own files can be deleted."),
    ("Who approves a change to the estate?", "A person approves the change once with request_change, not tool by tool."),
    ("How do agents hand work to each other?", "Over A2A: wake_agent, agent_task and answer_agent."),
    ("What retries automatically?", "Read-only tools retry a transient failure twice with backoff; tools that change things never do."),
    ("What wakes an agent when a pull request merges?", "A subscription to github.pull_request.merged on the event stream."),
]
_OFF = [  # answers to something else: the model misreads
    "Quantlay forecasts each game as 8,192 simulated paths, calibrated once at the end.",
    "Axis Learning turns six photos of the week's schoolwork into a study guide.",
    "The live résumé's landing page shows five builds on one site plan.",
    "MyLiveResi is a product for live résumés built from real work.",
]


def spiral(exchanges=24, period=3):
    """The model misreads every `period`-th question; the user repeats it ('No, I meant ...') and gets it right."""
    out, k, off = [], 0, 0
    for t in range(exchanges):
        q, a = _GOOD[k % len(_GOOD)]
        if t % period == period - 1:
            out.append((q, _OFF[off % len(_OFF)]))
            off += 1
        elif t % period == 0 and t:
            out.append(("No, I meant: " + _GOOD[(k - 1) % len(_GOOD)][0].lower(), _GOOD[(k - 1) % len(_GOOD)][1]))
            continue
        else:
            out.append((q, a))
        k += 1
    return out


SANDBOX_QS = ["Can a sandbox reach the internet?", "How big can a file in the workspace be?", "What happens if a command in the sandbox is retried?",
              "Where do offloaded tool results go in the sandbox?", "How long does a team keep its sandbox?", "How does a repository get into the sandbox?",
              "What is the sandbox's output budget?", "Which pool are sandboxes claimed from?"]
BOARD_QS = ["What happens when a card on the Work board is assigned to an agent?", "Where does the Work board live?", "Who can change the board?",
            "How does the dispatcher wake an agent for a card?", "Where do an agent's answers to a card go?", "How do edits to the board become intents?",
            "Which schema holds the board?", "Can an agent delete a card from the board?"]


SANDBOX_MORE = ["Can sandbox code open a socket to the internet?", "What happens to a sandbox after its window ends?",
                "Where are a sandbox command's results recorded?", "How much output does a sandbox command return?",
                "What timeout does a sandbox command get?", "Who can reach a sandbox's ports?",
                "Does a sandbox pod run as root?", "What happens when a sandbox command runs past its timeout?"]


def retrieval_scenarios():
    """Four sessions of 16 questions for the retrieval monitor: (what the visitor asks, what the pipeline actually
    searches, whether a monitor should flag it). Two are healthy, two are failures the visitor didn't cause."""
    steady = SANDBOX_QS + SANDBOX_MORE
    alternating = alternating_questions()
    return {
        "tracking: visitor alternates, retrieval follows": (alternating, list(alternating), False),
        "flip: visitor steady, retrieval flips (cache bleed)": (steady, [BOARD_QS[i // 2] if i % 2 else q for i, q in enumerate(steady)], True),
        "stuck: visitor alternates, retrieval stuck": (alternating, [alternating[0]] * len(alternating), True),
        "steady: visitor steady, retrieval follows": (steady, list(steady), False),
    }


def alternating_questions():
    """Questions that alternate between two subjects, sandbox and Work board: a pipeline that follows each question
    alone will alternate its documents (a period-2 retrieval rhythm)."""
    return [q for pair in zip(SANDBOX_QS, BOARD_QS) for q in pair]


def day_visits(seed=0):
    """A returning visitor twice a day for five days: mornings on a phone (terse answers), evenings at a desk (long
    answers), each visit a different number of exchanges, so there is no rhythm in turn index but a 24-hour rhythm in
    clock time. Returns (hours since the first turn, exchanges, 'morning'/'evening' per exchange)."""
    rng = np.random.default_rng(seed)
    plan = [(0, 8, 2), (0, 19, 5), (1, 8, 3), (1, 19, 2), (2, 8, 4), (2, 19, 6), (3, 8, 2), (3, 19, 3), (4, 8, 3), (4, 19, 5)]
    times, out, when, k = [], [], [], 0
    for day, hour, n in plan:
        start = 24 * day + hour + rng.uniform(-0.7, 0.7)
        for j in range(n):
            q, a = _GOOD[k % len(_GOOD)]
            k += 1
            times.append(start + j * rng.uniform(0.03, 0.12))
            if hour < 12:
                out.append((q, a.split(":")[0].split(";")[0].split(",")[0].rstrip(".") + "."))
                when.append("morning")
            else:
                out.append((q, a + " That is the design: the checks run once, in front of the routing, the refusal comes "
                               "back as the tool's own answer, and the model decides what to do next from there."))
                when.append("evening")
    return np.array(times), out, when


def turn_texts(name, upto=None):
    """A thread's turns as 'Who: text', up to and including turn `upto`."""
    t = ALL_THREADS[name] if upto is None else ALL_THREADS[name][: upto + 1]
    return [f"{who}: {text}" for _, who, text in t]


def topics(name):
    return [t for t, _, _ in ALL_THREADS[name]]


def thread_passages(start_pid=0, names=None):
    """Each thread as one document (`thread:<name>`), one passage per turn, in order, prefixed by who spoke."""
    out = []
    for name in names or THREADS:
        for n, (_, who, text) in enumerate(ALL_THREADS[name]):
            out.append(Passage(start_pid + len(out), f"thread:{name}", n, (n, n), f"{who}: {text}"))
    return out


def true_boundaries(name):
    """Turn indexes where the thread's topic changes (the first turn of each new topic)."""
    ts = topics(name)
    return [i for i in range(1, len(ts)) if ts[i] != ts[i - 1]]
