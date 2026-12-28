// The phase 1a test scene: 30 seconds, Leo and Ava, with sample dialogue.
const ev = (who, type, at, extra) => ({ who, type, at, ...extra });
const walk = (who, at, dur, to, type = "walk") => ev(who, type, at, { dur, to });
const act = (who, at, dur, name) => ev(who, "gesture", at, { dur, name });
const feel = (who, at, value) => ev(who, "expression", at, { value });
const look = (who, at, target) => ev(who, "look", at, { target });

export const DEMO_FILM = {
  version: 1,
  title: "Sour morning",
  cast: [
    { id: "leo", name: "Leo Lemon", voice: "Kore", appearance: { kind: "fruit", fruit: "lemon", accessory: "cap" } },
    { id: "ava", name: "Ava Apple", voice: "Puck", appearance: { kind: "fruit", fruit: "apple", accessory: "glasses" } },
  ],
  scenes: [{
    start: { leo: { x: -140 }, ava: { x: 1100 } },
    shots: [
      { seconds: 10, set: "park", events: [
        walk("leo", 0.5, 3.5, 320, "enter"), feel("leo", 4.2, "happy"), act("leo", 4.4, 2, "wave"),
        { who: "leo", type: "say", at: 2, dur: 2.5, text: "Ava, have you seen the basket?" },
        walk("ava", 5, 3.5, 650, "enter"), look("leo", 6, "ava"), look("ava", 8.5, "leo"), feel("leo", 8, "neutral"), act("ava", 8.8, 1.2, "hips"),
        { who: "ava", type: "say", at: 6.2, dur: 2.5, text: "I thought you were bringing it!" },
      ] },
      { seconds: 10, set: "park", camera: { x: 485, y: 340, zoom: 1.45 }, events: [
        feel("ava", 0, "angry"), act("ava", 0.5, 2.5, "point"), feel("leo", 1, "surprised"), act("leo", 1, 1.4, "startle"),
        { who: "leo", type: "say", at: 1.5, dur: 2.5, text: "I brought the lemons, not the basket." },
        feel("leo", 3.5, "worried"), act("leo", 3.8, 2, "shrug"), feel("ava", 5.5, "sad"), look("ava", 6, "camera"), walk("leo", 7, 2, 500), look("leo", 9, "ava"),
        { who: "ava", type: "say", at: 5, dur: 2.5, text: "Then what are we supposed to squeeze?" },
      ] },
      { seconds: 10, set: "park", events: [
        look("ava", 0.5, "leo"), feel("leo", 0.5, "happy"), act("leo", 1, 2, "wave"), feel("ava", 2.5, "surprised"), act("ava", 2.7, 1, "startle"),
        { who: "leo", type: "say", at: 1.5, dur: 2.5, text: "Maybe we can just share one." },
        feel("ava", 4, "happy"), act("ava", 4.2, 2.2, "cheer"), act("leo", 4.4, 2, "cheer"),
        { who: "ava", type: "say", at: 4.5, dur: 2.5, text: "Only if you promise not to eat it first." },
        walk("leo", 7, 3, 1150, "exit"), walk("ava", 7.3, 2.7, 1150, "exit"),
      ] },
    ],
  }],
};
