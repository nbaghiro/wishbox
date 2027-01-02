// Generates src/14-flows.html: sequence diagrams in the doc's SVG vocabulary.
const fs = require("fs");
const path = require("path");
const LANES = ["Child", "Client", "Turn service", "Model", "Engine and Lumen", "Server"];
const X = (i) => 60 + i * 112;
function seq(id, steps, label) {
    const rowH = 30, top = 58;
    const h = top + steps.length * rowH + 20;
    let s = `<svg class="seq" viewBox="0 0 680 ${h}" role="img" aria-label="${label}"><defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#3A2E27"/></marker></defs>`;
    LANES.forEach((n, i) => {
        s += `<rect class="box${i === 3 ? " sky" : i === 4 ? " apricot" : ""}" x="${X(i) - 50}" y="8" width="100" height="30" rx="8"/>`;
        s += `<text class="t-name" x="${X(i)}" y="28" text-anchor="middle">${n}</text>`;
        s += `<line class="life" x1="${X(i)}" y1="38" x2="${X(i)}" y2="${h - 8}"/>`;
    });
    steps.forEach(([a, b, t, dashed], k) => {
        const y = top + k * rowH + 10;
        if (a === b) {
            s += `<rect class="box gold" x="${X(a) - 6}" y="${y - 8}" width="12" height="16" rx="3"/>`;
            const anchor = a >= 4 ? "end" : "start";
            const tx = a >= 4 ? X(a) - 12 : X(a) + 12;
            s += `<text class="t-body" x="${tx}" y="${y + 4}" text-anchor="${anchor}">${t}</text>`;
        } else {
            const x1 = X(a) + (b > a ? 4 : -4), x2 = X(b) + (b > a ? -4 : 4);
            s += `<path class="wire${dashed ? " q" : ""}" d="M${x1} ${y}H${x2}" marker-end="url(#${id})"/>`;
            s += `<text class="t-small" x="${(X(a) + X(b)) / 2}" y="${y - 5}" text-anchor="middle">${t}</text>`;
        }
    });
    return s + "</svg>";
}
const flows = [
  { n: "14.1", t: "A first game", lead: "A child says what they want and is playing within seconds. The full build continues in the background and is offered as a new version, never swapped in under them.",
    id: "s1", steps: [
      [0,1,"“a snow cat climbing lantern mountains”"],[1,2,"Turn · home.prompt"],[2,3,"Safety and route, in parallel"],[3,2,"Class: new game",1],
      [2,3,"Fast brief"],[3,2,"Line streams, then brief",1],[2,1,"say.delta: Boo starts talking",1],[2,2,"Layout generators place the level"],
      [2,1,"ops: whole recipe",1],[1,4,"Load version 1"],[4,1,"Frames: build sweep; review in a worker",1],[1,5,"Confirm v1 by hash"],
      [5,5,"ReviewVersion in the farm"],[2,5,"BuildFull starts",1],[5,1,"Verdict stored; v2 offered later",1]],
    after: ["The child hears Boo in about 1.5 s and sees parts land in about 3 s (targets, section 16.1).","If the fast brief fails validation twice, Boo offers three starter games that match the words instead of a broken one."] },
  { n: "14.2", t: "An edit by chat, and a fix", lead: "“Add seven snowmen and make the door need 18 gems.” The edit lands; Lumen finds that the planner can't collect 18 gems in reach of the door and offers a fix.",
    id: "s2", steps: [
      [0,1,"Words, plus the selected zone"],[1,2,"Turn · builder.chat with versionId"],[2,2,"Context: index, last review, turns"],[2,3,"Route, then content patch"],
      [3,2,"Ops (snowmen, gate 18)",1],[2,2,"Validate and minimise"],[2,1,"ops and cards: foes",1],[1,4,"Apply, run, regionOf(ops)"],
      [4,1,"Camera moves; snowmen pop in",1],[4,4,"Review: planner collects 12 of 18"],[4,1,"Verdict: note, with two fixes as ops",1],[1,0,"Lumen's card: “Need 12 instead” or “add gems”",1],
      [0,1,"Taps “Need 12 instead”"],[1,4,"card.action: ops recomputed on current version"],[4,1,"Passes; ledge glow and path",1]],
    after: ["The card action never calls a model: the fix's ops travel with the request.","If the child edits between the finding and the tap, the fix is recomputed against the new version before it is applied."] },
  { n: "14.3", t: "A new mechanic", lead: "“Can the plants grow into platforms when I water them?” The engine has no such trait, so Boo writes two, and Lumen tests them before the child sees them.",
    id: "s3", steps: [
      [0,1,"Request"],[1,2,"Turn · builder.chat"],[2,3,"Route: new mechanic"],[2,1,"progress: Pages is writing a rule",1],
      [2,3,"Trait writer"],[3,2,"watering-can and plant, with probes",1],[2,2,"Parse, check, lint, compile"],[2,4,"Probes on the server"],
      [4,2,"Pass; slider ranges measured",1],[2,1,"ops: link traits, add plants; card: mechanic",1],[1,4,"Apply and review with new moves"],[4,1,"Finishable; route uses plants",1],
      [1,0,"Mechanic card with sliders and a rule card",1]],
    after: ["After two failed repairs, Boo says it couldn't make that work yet and offers the nearest thing the engine can do (a moving platform, for example).","The new trait is reviewed again on the server before anything using it can be shared."] },
  { n: "14.4", t: "Sharing", lead: "A child asks to share with a cousin. Nothing leaves the family without a grown-up, and nothing goes beyond the family without a person reviewing it.",
    id: "s4", steps: [
      [0,1,"“Share with Leila”"],[1,5,"POST share: version, scope family"],[5,5,"Check the server verdict"],[5,5,"Ask a grown-up (email and app)"],
      [5,5,"Approved within 14 days"],[5,5,"Text and picture checks again"],[5,5,"Sign bundle: hash, engine, verdict"],[5,1,"Shared; link for the family",1],
      [1,0,"Boo: “Leila can play it now”",1]],
    after: ["Sharing beyond the family adds a moderator step before signing, and is off by default until the pilot shows it can be staffed (decision D6).","A report unpublishes first and decides later; ReportGame recalls remixes too."] },
];
let html = `<section class="chapter" data-num="14" data-title="End-to-end flows">
  <div class="chapter-head">
    <div class="num">Section 14</div>
    <h2>End-to-end flows</h2>
    <p class="lead">Four flows that cross every part of the system. Each diagram reads top to bottom; solid arrows are requests, dashed arrows are results and streamed events, gold marks are work done in place.</p>
  </div>
`;
for (const f of flows) {
    html += `
  <h3><span class="n">${f.n}</span>${f.t}</h3>
  <p>${f.lead}</p>
  <figure>
    <div class="frame white">${seq(f.id, f.steps, f.t)}</div>
    <figcaption><b>Figure ${f.n}. ${f.t}.</b></figcaption>
  </figure>
  <ul>${f.after.map((a) => `<li>${a}</li>`).join("")}</ul>
`;
}
html += `
  <h3><span class="n">14.5</span>Other flows, in brief</h3>
  <table>
    <thead><tr><th style="width:24%">Flow</th><th>What happens</th></tr></thead>
    <tbody>
      <tr><td>Undo and restore</td><td>The pointer moves; the review comes from the cache by hash; no model, no new review</td></tr>
      <tr><td>Remix</td><td>A new game whose first version's parent is the shared version; traits come by hash; the original's sharing scope carries over</td></tr>
      <tr><td>Too hard, after play</td><td><code>play.after</code> with the run summary; one local change, usually near where hearts were lost</td></tr>
      <tr><td>Resume tomorrow</td><td><code>home.resume</code> needs no model; Boo's line comes from a template using the last turns</td></tr>
      <tr><td>A grown-up turns off sharing</td><td>Shares are unpublished; ReportGame-style recall without a moderator step</td></tr>
      <tr><td>A parent deletes a child</td><td>DeleteChild removes data everywhere within 30 days and confirms by email</td></tr>
    </tbody>
  </table>
</section>
`;
fs.writeFileSync(path.join(__dirname, "..", "src", "14-flows.html"), html);
console.log("wrote 14-flows.html");
