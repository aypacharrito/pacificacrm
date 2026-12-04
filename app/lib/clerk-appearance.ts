/** One Clerk look for sign-in, sign-up, the profile menu and Manage account, so none of them reads as Clerk's own
 *  page. Colours come from CSS variables (set in login.module.css for the sign-in pages and in liquid-glass.css for
 *  the CRM), so light and dark both follow the app. */
const field = {minHeight: "46px", background: "var(--clerk-control)", color: "var(--clerk-ink)", border: 0, boxShadow: "none", borderRadius: "12px"};
const pill = {minHeight: "46px", borderRadius: "999px", boxShadow: "none", textTransform: "none" as const, fontWeight: 600};

export const pacificaClerkVariables = {
  colorPrimary: "var(--clerk-accent)", colorPrimaryForeground: "var(--clerk-on-accent)", colorBackground: "var(--clerk-surface)",
  colorForeground: "var(--clerk-ink)", colorMutedForeground: "var(--clerk-muted)", colorInput: "var(--clerk-control)",
  colorInputForeground: "var(--clerk-ink)", colorNeutral: "var(--clerk-ink)", colorDanger: "#ff453a",
  borderRadius: "12px", fontFamily: "Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif", fontSize: "15px",
};

/** For forms that sit inside Pacifica's own card (sign-in, sign-up): Clerk's card chrome and title go away. */
export const pacificaAuthAppearance = {
  variables: pacificaClerkVariables,
  elements: {
    rootBox: {width: "100%", maxWidth: "100%"}, cardBox: {width: "100%", boxShadow: "none", background: "transparent", border: 0},
    card: {width: "100%", boxShadow: "none", border: 0, padding: 0, background: "transparent"},
    headerTitle: {display: "none"}, headerSubtitle: {display: "none"}, header: {display: "none"},
    socialButtonsBlockButton: {...pill, color: "var(--clerk-ink)", border: 0, background: "var(--clerk-control)"},
    dividerLine: {background: "var(--clerk-line)"}, dividerText: {color: "var(--clerk-muted)"},
    formFieldLabel: {color: "var(--clerk-ink)", fontWeight: 550}, formFieldInput: field, otpCodeFieldInput: field,
    formButtonPrimary: pill, footer: {background: "transparent", boxShadow: "none"},
    footerAction: {background: "transparent"}, footerActionLink: {color: "var(--clerk-accent)", fontWeight: 600},
  },
};

/** For Clerk's floating surfaces in the CRM: the avatar menu and the Manage account window. */
export const pacificaClerkAppearance = {
  variables: pacificaClerkVariables,
  elements: {
    userButtonPopoverCard: {background: "var(--clerk-sheet)", backdropFilter: "blur(40px) saturate(180%)", borderRadius: "16px", border: 0,
      boxShadow: "inset 0 0 0 .5px var(--clerk-line), 0 24px 70px rgb(0 0 0 / .4)"},
    userButtonPopoverMain: {background: "transparent"}, userButtonPopoverFooter: {background: "transparent"},
    userButtonPopoverActionButton: {borderRadius: "10px", minHeight: "40px"},
    userButtonAvatarBox: {width: "32px", height: "32px"},
    modalBackdrop: {background: "rgb(0 0 0 / .35)", backdropFilter: "blur(6px)"},
    modalContent: {borderRadius: "22px", overflow: "hidden"},
    cardBox: {background: "var(--clerk-sheet)", borderRadius: "22px", border: 0, boxShadow: "inset 0 0 0 .5px var(--clerk-line), 0 30px 90px rgb(0 0 0 / .45)"},
    navbar: {background: "transparent", borderRight: "1px solid var(--clerk-line)"},
    scrollBox: {background: "transparent", borderRadius: 0, boxShadow: "none", border: 0},
    pageScrollBox: {padding: "28px"}, profileSectionPrimaryButton: {borderRadius: "999px"},
    formFieldInput: field, formButtonPrimary: pill, footer: {background: "transparent"},
  },
};
