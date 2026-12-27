/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as authEmail from "../authEmail.js";
import type * as billing from "../billing.js";
import type * as campRegistrations from "../campRegistrations.js";
import type * as campSessions from "../campSessions.js";
import type * as campWaitlist from "../campWaitlist.js";
import type * as camps from "../camps.js";
import type * as crons from "../crons.js";
import type * as customLevels from "../customLevels.js";
import type * as freeAgents from "../freeAgents.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as invites from "../invites.js";
import type * as ipRateLimits from "../ipRateLimits.js";
import type * as leagues from "../leagues.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_adminAttention from "../lib/adminAttention.js";
import type * as lib_assignedPrograms from "../lib/assignedPrograms.js";
import type * as lib_authEmail from "../lib/authEmail.js";
import type * as lib_authEmailTemplates from "../lib/authEmailTemplates.js";
import type * as lib_authOrigins from "../lib/authOrigins.js";
import type * as lib_authUsers from "../lib/authUsers.js";
import type * as lib_billedFees from "../lib/billedFees.js";
import type * as lib_bracket from "../lib/bracket.js";
import type * as lib_campInput from "../lib/campInput.js";
import type * as lib_campLookup from "../lib/campLookup.js";
import type * as lib_campPublicList from "../lib/campPublicList.js";
import type * as lib_campRegistrants from "../lib/campRegistrants.js";
import type * as lib_campRegistration from "../lib/campRegistration.js";
import type * as lib_campRegistrationReads from "../lib/campRegistrationReads.js";
import type * as lib_campRegistrationRules from "../lib/campRegistrationRules.js";
import type * as lib_campRegistrationWrites from "../lib/campRegistrationWrites.js";
import type * as lib_campRegistrationsMine from "../lib/campRegistrationsMine.js";
import type * as lib_campSessionInput from "../lib/campSessionInput.js";
import type * as lib_campWaitlist from "../lib/campWaitlist.js";
import type * as lib_campWaitlistWrites from "../lib/campWaitlistWrites.js";
import type * as lib_connectedAccounts from "../lib/connectedAccounts.js";
import type * as lib_customLevelInput from "../lib/customLevelInput.js";
import type * as lib_demoConnectedAccounts from "../lib/demoConnectedAccounts.js";
import type * as lib_divisions from "../lib/divisions.js";
import type * as lib_doubleBracket from "../lib/doubleBracket.js";
import type * as lib_feeAssessmentWrites from "../lib/feeAssessmentWrites.js";
import type * as lib_forbidden from "../lib/forbidden.js";
import type * as lib_freeAgent from "../lib/freeAgent.js";
import type * as lib_gameResults from "../lib/gameResults.js";
import type * as lib_individualRegistration from "../lib/individualRegistration.js";
import type * as lib_inviteInput from "../lib/inviteInput.js";
import type * as lib_inviteLookup from "../lib/inviteLookup.js";
import type * as lib_inviteStatus from "../lib/inviteStatus.js";
import type * as lib_inviteToken from "../lib/inviteToken.js";
import type * as lib_inviteWrites from "../lib/inviteWrites.js";
import type * as lib_ipRateLimit from "../lib/ipRateLimit.js";
import type * as lib_leagueDivision from "../lib/leagueDivision.js";
import type * as lib_leagueFilters from "../lib/leagueFilters.js";
import type * as lib_leagueInput from "../lib/leagueInput.js";
import type * as lib_leagueStatus from "../lib/leagueStatus.js";
import type * as lib_locationInput from "../lib/locationInput.js";
import type * as lib_logoFile from "../lib/logoFile.js";
import type * as lib_memberships from "../lib/memberships.js";
import type * as lib_minorName from "../lib/minorName.js";
import type * as lib_myRegistrations from "../lib/myRegistrations.js";
import type * as lib_nameCharacters from "../lib/nameCharacters.js";
import type * as lib_organizationInput from "../lib/organizationInput.js";
import type * as lib_organizationLogo from "../lib/organizationLogo.js";
import type * as lib_password from "../lib/password.js";
import type * as lib_paymentRefusal from "../lib/paymentRefusal.js";
import type * as lib_paymentWrites from "../lib/paymentWrites.js";
import type * as lib_payments from "../lib/payments.js";
import type * as lib_playerCharge from "../lib/playerCharge.js";
import type * as lib_poolBracket from "../lib/poolBracket.js";
import type * as lib_pools from "../lib/pools.js";
import type * as lib_previewOrigin from "../lib/previewOrigin.js";
import type * as lib_price from "../lib/price.js";
import type * as lib_priceLine from "../lib/priceLine.js";
import type * as lib_priced from "../lib/priced.js";
import type * as lib_programTypesOpen from "../lib/programTypesOpen.js";
import type * as lib_programs from "../lib/programs.js";
import type * as lib_publicBracket from "../lib/publicBracket.js";
import type * as lib_publicLeague from "../lib/publicLeague.js";
import type * as lib_publicList from "../lib/publicList.js";
import type * as lib_publicPage from "../lib/publicPage.js";
import type * as lib_publicPools from "../lib/publicPools.js";
import type * as lib_publicSeason from "../lib/publicSeason.js";
import type * as lib_pushConfig from "../lib/pushConfig.js";
import type * as lib_pushMessage from "../lib/pushMessage.js";
import type * as lib_pushResponse from "../lib/pushResponse.js";
import type * as lib_pushSubscription from "../lib/pushSubscription.js";
import type * as lib_pushTestKit from "../lib/pushTestKit.js";
import type * as lib_pushTestSend from "../lib/pushTestSend.js";
import type * as lib_registration from "../lib/registration.js";
import type * as lib_returnTo from "../lib/returnTo.js";
import type * as lib_roleChange from "../lib/roleChange.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_rosterEntry from "../lib/rosterEntry.js";
import type * as lib_rosterWrites from "../lib/rosterWrites.js";
import type * as lib_scoreReports from "../lib/scoreReports.js";
import type * as lib_searchQuery from "../lib/searchQuery.js";
import type * as lib_searchRows from "../lib/searchRows.js";
import type * as lib_seasonInput from "../lib/seasonInput.js";
import type * as lib_seasonLookup from "../lib/seasonLookup.js";
import type * as lib_seasonPriceWrites from "../lib/seasonPriceWrites.js";
import type * as lib_seasonPricing from "../lib/seasonPricing.js";
import type * as lib_seasonStatus from "../lib/seasonStatus.js";
import type * as lib_seedCallLimits from "../lib/seedCallLimits.js";
import type * as lib_signInThrottle from "../lib/signInThrottle.js";
import type * as lib_slugs from "../lib/slugs.js";
import type * as lib_sports from "../lib/sports.js";
import type * as lib_stagingDeployment from "../lib/stagingDeployment.js";
import type * as lib_standings from "../lib/standings.js";
import type * as lib_stripeConfig from "../lib/stripeConfig.js";
import type * as lib_stripeEvents from "../lib/stripeEvents.js";
import type * as lib_teamCharge from "../lib/teamCharge.js";
import type * as lib_teamConfirmation from "../lib/teamConfirmation.js";
import type * as lib_teamInput from "../lib/teamInput.js";
import type * as lib_teamInviteInput from "../lib/teamInviteInput.js";
import type * as lib_tenantWrites from "../lib/tenantWrites.js";
import type * as lib_testOnly from "../lib/testOnly.js";
import type * as lib_testStripeCalls from "../lib/testStripeCalls.js";
import type * as lib_tournamentBracket from "../lib/tournamentBracket.js";
import type * as lib_tournamentDetails from "../lib/tournamentDetails.js";
import type * as lib_tournamentEdit from "../lib/tournamentEdit.js";
import type * as lib_tournamentInput from "../lib/tournamentInput.js";
import type * as lib_tournamentLookup from "../lib/tournamentLookup.js";
import type * as lib_tournamentPoolBracket from "../lib/tournamentPoolBracket.js";
import type * as lib_tournamentPools from "../lib/tournamentPools.js";
import type * as lib_trainingInput from "../lib/trainingInput.js";
import type * as lib_trainingLookup from "../lib/trainingLookup.js";
import type * as lib_trainingPattern from "../lib/trainingPattern.js";
import type * as lib_trainingPublicList from "../lib/trainingPublicList.js";
import type * as lib_trainingRegistrants from "../lib/trainingRegistrants.js";
import type * as lib_trainingRegistration from "../lib/trainingRegistration.js";
import type * as lib_trainingRegistrationReads from "../lib/trainingRegistrationReads.js";
import type * as lib_trainingRegistrationRules from "../lib/trainingRegistrationRules.js";
import type * as lib_trainingRegistrationWrites from "../lib/trainingRegistrationWrites.js";
import type * as lib_trainingRegistrationsMine from "../lib/trainingRegistrationsMine.js";
import type * as lib_trainingWaitlist from "../lib/trainingWaitlist.js";
import type * as lib_trainingWaitlistQueue from "../lib/trainingWaitlistQueue.js";
import type * as lib_trainingWaitlistReads from "../lib/trainingWaitlistReads.js";
import type * as lib_trainingWaitlistWrites from "../lib/trainingWaitlistWrites.js";
import type * as lib_unverifiedAccounts from "../lib/unverifiedAccounts.js";
import type * as lib_userName from "../lib/userName.js";
import type * as lib_users from "../lib/users.js";
import type * as lib_waitlist from "../lib/waitlist.js";
import type * as locations from "../locations.js";
import type * as memberships from "../memberships.js";
import type * as organizations from "../organizations.js";
import type * as passwordReset from "../passwordReset.js";
import type * as payments from "../payments.js";
import type * as payments_availability from "../payments/availability.js";
import type * as payments_fee from "../payments/fee.js";
import type * as payments_feeSettings from "../payments/feeSettings.js";
import type * as programEnds from "../programEnds.js";
import type * as programs from "../programs.js";
import type * as push from "../push.js";
import type * as pushSend from "../pushSend.js";
import type * as rosterEntries from "../rosterEntries.js";
import type * as scoreReports from "../scoreReports.js";
import type * as search from "../search.js";
import type * as seasons from "../seasons.js";
import type * as seed from "../seed.js";
import type * as seedAssets from "../seedAssets.js";
import type * as signInThrottle from "../signInThrottle.js";
import type * as stripe_checkoutEvents from "../stripe/checkoutEvents.js";
import type * as stripe_events from "../stripe/events.js";
import type * as stripe_fakeGateway from "../stripe/fakeGateway.js";
import type * as stripe_gateway from "../stripe/gateway.js";
import type * as stripe_gatewayError from "../stripe/gatewayError.js";
import type * as stripe_handlers from "../stripe/handlers.js";
import type * as stripe_webhook from "../stripe/webhook.js";
import type * as stripeConnect from "../stripeConnect.js";
import type * as teamInvites from "../teamInvites.js";
import type * as teams from "../teams.js";
import type * as testing from "../testing.js";
import type * as tournamentGames from "../tournamentGames.js";
import type * as tournaments from "../tournaments.js";
import type * as trainingClasses from "../trainingClasses.js";
import type * as trainingRegistrations from "../trainingRegistrations.js";
import type * as trainingWaitlist from "../trainingWaitlist.js";
import type * as trainings from "../trainings.js";
import type * as unverifiedAccounts from "../unverifiedAccounts.js";
import type * as users from "../users.js";
import type * as waitlist from "../waitlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  authEmail: typeof authEmail;
  billing: typeof billing;
  campRegistrations: typeof campRegistrations;
  campSessions: typeof campSessions;
  campWaitlist: typeof campWaitlist;
  camps: typeof camps;
  crons: typeof crons;
  customLevels: typeof customLevels;
  freeAgents: typeof freeAgents;
  health: typeof health;
  http: typeof http;
  invites: typeof invites;
  ipRateLimits: typeof ipRateLimits;
  leagues: typeof leagues;
  "lib/access": typeof lib_access;
  "lib/adminAttention": typeof lib_adminAttention;
  "lib/assignedPrograms": typeof lib_assignedPrograms;
  "lib/authEmail": typeof lib_authEmail;
  "lib/authEmailTemplates": typeof lib_authEmailTemplates;
  "lib/authOrigins": typeof lib_authOrigins;
  "lib/authUsers": typeof lib_authUsers;
  "lib/billedFees": typeof lib_billedFees;
  "lib/bracket": typeof lib_bracket;
  "lib/campInput": typeof lib_campInput;
  "lib/campLookup": typeof lib_campLookup;
  "lib/campPublicList": typeof lib_campPublicList;
  "lib/campRegistrants": typeof lib_campRegistrants;
  "lib/campRegistration": typeof lib_campRegistration;
  "lib/campRegistrationReads": typeof lib_campRegistrationReads;
  "lib/campRegistrationRules": typeof lib_campRegistrationRules;
  "lib/campRegistrationWrites": typeof lib_campRegistrationWrites;
  "lib/campRegistrationsMine": typeof lib_campRegistrationsMine;
  "lib/campSessionInput": typeof lib_campSessionInput;
  "lib/campWaitlist": typeof lib_campWaitlist;
  "lib/campWaitlistWrites": typeof lib_campWaitlistWrites;
  "lib/connectedAccounts": typeof lib_connectedAccounts;
  "lib/customLevelInput": typeof lib_customLevelInput;
  "lib/demoConnectedAccounts": typeof lib_demoConnectedAccounts;
  "lib/divisions": typeof lib_divisions;
  "lib/doubleBracket": typeof lib_doubleBracket;
  "lib/feeAssessmentWrites": typeof lib_feeAssessmentWrites;
  "lib/forbidden": typeof lib_forbidden;
  "lib/freeAgent": typeof lib_freeAgent;
  "lib/gameResults": typeof lib_gameResults;
  "lib/individualRegistration": typeof lib_individualRegistration;
  "lib/inviteInput": typeof lib_inviteInput;
  "lib/inviteLookup": typeof lib_inviteLookup;
  "lib/inviteStatus": typeof lib_inviteStatus;
  "lib/inviteToken": typeof lib_inviteToken;
  "lib/inviteWrites": typeof lib_inviteWrites;
  "lib/ipRateLimit": typeof lib_ipRateLimit;
  "lib/leagueDivision": typeof lib_leagueDivision;
  "lib/leagueFilters": typeof lib_leagueFilters;
  "lib/leagueInput": typeof lib_leagueInput;
  "lib/leagueStatus": typeof lib_leagueStatus;
  "lib/locationInput": typeof lib_locationInput;
  "lib/logoFile": typeof lib_logoFile;
  "lib/memberships": typeof lib_memberships;
  "lib/minorName": typeof lib_minorName;
  "lib/myRegistrations": typeof lib_myRegistrations;
  "lib/nameCharacters": typeof lib_nameCharacters;
  "lib/organizationInput": typeof lib_organizationInput;
  "lib/organizationLogo": typeof lib_organizationLogo;
  "lib/password": typeof lib_password;
  "lib/paymentRefusal": typeof lib_paymentRefusal;
  "lib/paymentWrites": typeof lib_paymentWrites;
  "lib/payments": typeof lib_payments;
  "lib/playerCharge": typeof lib_playerCharge;
  "lib/poolBracket": typeof lib_poolBracket;
  "lib/pools": typeof lib_pools;
  "lib/previewOrigin": typeof lib_previewOrigin;
  "lib/price": typeof lib_price;
  "lib/priceLine": typeof lib_priceLine;
  "lib/priced": typeof lib_priced;
  "lib/programTypesOpen": typeof lib_programTypesOpen;
  "lib/programs": typeof lib_programs;
  "lib/publicBracket": typeof lib_publicBracket;
  "lib/publicLeague": typeof lib_publicLeague;
  "lib/publicList": typeof lib_publicList;
  "lib/publicPage": typeof lib_publicPage;
  "lib/publicPools": typeof lib_publicPools;
  "lib/publicSeason": typeof lib_publicSeason;
  "lib/pushConfig": typeof lib_pushConfig;
  "lib/pushMessage": typeof lib_pushMessage;
  "lib/pushResponse": typeof lib_pushResponse;
  "lib/pushSubscription": typeof lib_pushSubscription;
  "lib/pushTestKit": typeof lib_pushTestKit;
  "lib/pushTestSend": typeof lib_pushTestSend;
  "lib/registration": typeof lib_registration;
  "lib/returnTo": typeof lib_returnTo;
  "lib/roleChange": typeof lib_roleChange;
  "lib/roles": typeof lib_roles;
  "lib/rosterEntry": typeof lib_rosterEntry;
  "lib/rosterWrites": typeof lib_rosterWrites;
  "lib/scoreReports": typeof lib_scoreReports;
  "lib/searchQuery": typeof lib_searchQuery;
  "lib/searchRows": typeof lib_searchRows;
  "lib/seasonInput": typeof lib_seasonInput;
  "lib/seasonLookup": typeof lib_seasonLookup;
  "lib/seasonPriceWrites": typeof lib_seasonPriceWrites;
  "lib/seasonPricing": typeof lib_seasonPricing;
  "lib/seasonStatus": typeof lib_seasonStatus;
  "lib/seedCallLimits": typeof lib_seedCallLimits;
  "lib/signInThrottle": typeof lib_signInThrottle;
  "lib/slugs": typeof lib_slugs;
  "lib/sports": typeof lib_sports;
  "lib/stagingDeployment": typeof lib_stagingDeployment;
  "lib/standings": typeof lib_standings;
  "lib/stripeConfig": typeof lib_stripeConfig;
  "lib/stripeEvents": typeof lib_stripeEvents;
  "lib/teamCharge": typeof lib_teamCharge;
  "lib/teamConfirmation": typeof lib_teamConfirmation;
  "lib/teamInput": typeof lib_teamInput;
  "lib/teamInviteInput": typeof lib_teamInviteInput;
  "lib/tenantWrites": typeof lib_tenantWrites;
  "lib/testOnly": typeof lib_testOnly;
  "lib/testStripeCalls": typeof lib_testStripeCalls;
  "lib/tournamentBracket": typeof lib_tournamentBracket;
  "lib/tournamentDetails": typeof lib_tournamentDetails;
  "lib/tournamentEdit": typeof lib_tournamentEdit;
  "lib/tournamentInput": typeof lib_tournamentInput;
  "lib/tournamentLookup": typeof lib_tournamentLookup;
  "lib/tournamentPoolBracket": typeof lib_tournamentPoolBracket;
  "lib/tournamentPools": typeof lib_tournamentPools;
  "lib/trainingInput": typeof lib_trainingInput;
  "lib/trainingLookup": typeof lib_trainingLookup;
  "lib/trainingPattern": typeof lib_trainingPattern;
  "lib/trainingPublicList": typeof lib_trainingPublicList;
  "lib/trainingRegistrants": typeof lib_trainingRegistrants;
  "lib/trainingRegistration": typeof lib_trainingRegistration;
  "lib/trainingRegistrationReads": typeof lib_trainingRegistrationReads;
  "lib/trainingRegistrationRules": typeof lib_trainingRegistrationRules;
  "lib/trainingRegistrationWrites": typeof lib_trainingRegistrationWrites;
  "lib/trainingRegistrationsMine": typeof lib_trainingRegistrationsMine;
  "lib/trainingWaitlist": typeof lib_trainingWaitlist;
  "lib/trainingWaitlistQueue": typeof lib_trainingWaitlistQueue;
  "lib/trainingWaitlistReads": typeof lib_trainingWaitlistReads;
  "lib/trainingWaitlistWrites": typeof lib_trainingWaitlistWrites;
  "lib/unverifiedAccounts": typeof lib_unverifiedAccounts;
  "lib/userName": typeof lib_userName;
  "lib/users": typeof lib_users;
  "lib/waitlist": typeof lib_waitlist;
  locations: typeof locations;
  memberships: typeof memberships;
  organizations: typeof organizations;
  passwordReset: typeof passwordReset;
  payments: typeof payments;
  "payments/availability": typeof payments_availability;
  "payments/fee": typeof payments_fee;
  "payments/feeSettings": typeof payments_feeSettings;
  programEnds: typeof programEnds;
  programs: typeof programs;
  push: typeof push;
  pushSend: typeof pushSend;
  rosterEntries: typeof rosterEntries;
  scoreReports: typeof scoreReports;
  search: typeof search;
  seasons: typeof seasons;
  seed: typeof seed;
  seedAssets: typeof seedAssets;
  signInThrottle: typeof signInThrottle;
  "stripe/checkoutEvents": typeof stripe_checkoutEvents;
  "stripe/events": typeof stripe_events;
  "stripe/fakeGateway": typeof stripe_fakeGateway;
  "stripe/gateway": typeof stripe_gateway;
  "stripe/gatewayError": typeof stripe_gatewayError;
  "stripe/handlers": typeof stripe_handlers;
  "stripe/webhook": typeof stripe_webhook;
  stripeConnect: typeof stripeConnect;
  teamInvites: typeof teamInvites;
  teams: typeof teams;
  testing: typeof testing;
  tournamentGames: typeof tournamentGames;
  tournaments: typeof tournaments;
  trainingClasses: typeof trainingClasses;
  trainingRegistrations: typeof trainingRegistrations;
  trainingWaitlist: typeof trainingWaitlist;
  trainings: typeof trainings;
  unverifiedAccounts: typeof unverifiedAccounts;
  users: typeof users;
  waitlist: typeof waitlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
};
