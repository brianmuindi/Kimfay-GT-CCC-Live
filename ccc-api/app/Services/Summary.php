<?php

namespace App\Services;

/**
 * The day in words, for a region, each subregion and each rep:
 * what went well, what to improve, and coaching questions that make the rep explain the hard parts.
 * Everything is worked out from the same figures as the dashboard, so it never disagrees with it.
 */
class Summary
{
    private static function kes(?float $v): string
    {
        $v = (float) $v;
        $a = abs($v);

        return 'KES '.($a >= 1e6 ? round($v / 1e6, 2).'M' : ($a >= 1e3 ? round($v / 1e3, 1).'K' : number_format($v)));
    }

    private static function pct(?float $v): string
    {
        return $v === null ? '—' : round($v * 100).'%';
    }

    /** Categories that sell together: an outlet that buys the first is asked for the others. */
    public const CROSS = [
        'TOILET PAPER' => ['SERVIETTES', 'POCKET TISSUE'],
        'SERVIETTES' => ['TOILET PAPER', 'ALUMINIUM FOIL'],
        'ALUMINIUM FOIL' => ['CLING FILM', 'SERVIETTES'],
        'CLING FILM' => ['ALUMINIUM FOIL'],
        'KITCHEN TOWELS' => ['SERVIETTES', 'ALUMINIUM FOIL'],
        'WIPES' => ['DIAPERS', 'BABY LOTION'],
        'BABY FORMULA' => ['WIPES', 'DIAPERS'],
        'DIAPERS' => ['WIPES'],
        'SANITARY PADS' => ['PANTY LINERS', 'WIPES'],
        'BATH SOAP' => ['BODY LOTION', 'BODY WASH'],
        'BODY LOTION' => ['BATH SOAP'],
        'FACIAL TISSUE' => ['POCKET TISSUE'],
        'DEO ROLL ON' => ['BATH SOAP'],
    ];

    /**
     * Coaching questions, several wordings each so reps don't all hear the same script.
     * The first wording of each is the original one, so answers saved before still match.
     * Placeholders in {braces}; kindOf() reads them back out of a saved question.
     */
    private const ASK = [
        'gain' => [
            'You are {gain} up on {when}. What did you do differently, and how will you make it happen every day?',
            'Up {gain} on {when}. What changed on the route, and can you keep it going tomorrow?',
            'That is {gain} more than {when}. Where did the extra sales come from, and what will keep them coming?',
            'Nice lift: {gain} ahead of {when}. Was it the outlets, the range or the timing, and how do you repeat it?',
        ],
        'basket' => [
            'Your best sellers today were {top}. {n} outlets took {from} but no {to}: will you offer them {to} next visit, and what else would you recommend to them?',
            '{top} sold best for you today. {n} of your {from} outlets did not take {to}. Can you pitch {to} to them, and which other category fits those shops?',
            'Top movers today: {top}. {n} outlets bought {from} without {to}. Which of them will take {to} tomorrow, and what other line would you suggest?',
        ],
        'topsku' => [
            'Your best sellers today were {top}. Why do they move, and which category would you recommend alongside them?',
            '{top} sold best for you today. What makes outlets pick them, and what other category could ride on them?',
            'Top movers today: {top}. Which category would you pair with them, and in which outlets will you try it?',
        ],
        'challenge' => [
            'You reported "{note}" ({time}). How many outlets did it affect, what did you do instead, and what support do you need?',
            'In the SFA you said "{note}" ({time}). What was the impact on your route, and what would stop it happening again?',
            'About your update "{note}" ({time}): which outlets did you miss because of it, and when will you cover them?',
        ],
        'nostart' => [
            "You didn't check in today. What happened, why wasn't your supervisor told before 9:00, and how will you recover the {planned}?",
            "No check-in from you today. What kept you off the route, and when will the {planned} you missed be covered?",
            "Your route stood empty today. Why didn't your supervisor hear by 9:00, and what's the plan for the {planned}?",
        ],
        'offcover' => [
            'Who visited your {planned} today, and how will you recover the missed orders this week?',
            'Your {planned} went without a visit today. Who covered them, and how will you win those orders back this week?',
        ],
        'down' => [
            'You are {gap} behind where you were on {when}. What was different today, and what will you do about it?',
            'Compared with {when}, you are down {gap}. Walk me through what went differently, and your plan to win it back.',
            'Today is {gap} short of {when}. Was it the outlets, the stock or the timing, and what will you change?',
            'On {when} you were {gap} further along than now. What changed on the route, and what is your fix?',
        ],
        'pace' => [
            'You are {gap} behind pace. Name the outlets on {route} route that will close it, and what you will sell each one.',
            'There is a {gap} gap to pace. Which outlets on {route} route are your best bets to close it, and with what order?',
            '{gap} still to recover against pace. Pick three outlets on {route} route and tell me the order you will ask each one for.',
            'Getting back on pace needs {gap} more. Where on {route} route is that money, outlet by outlet?',
        ],
        'late' => [
            'Your first check-in was {time}. What held you up, and what will you change so you are at your first outlet by {start} tomorrow?',
            'You checked in first at {time}. What slowed the morning, and what time will you leave so you are selling by {start}?',
            'The day started at {time} for you. What got in the way, and which outlet will you open by {start} tomorrow?',
            'First outlet at {time}, past the {start} deadline. What happened this morning, and what will be different tomorrow?',
        ],
        'cover' => [
            'You visited {done} of {planned} planned outlets. Which ones did you skip, why, and when will you see them?',
            '{done} of {planned} outlets on your plan got a visit. Which were missed, and when will you get to them?',
            'Your route had {planned} outlets and you reached {done}. What kept you from the rest, and when will they be covered?',
            'Only {done} of your {planned} planned calls happened. Name the outlets you missed and the day you will visit each.',
        ],
        'noorder' => [
            // {each}/{them}/{at}/{it} switch between one outlet and several (see the $ask call)
            "{outlets} you visited didn't buy. What exactly did {each} say, and what will you offer {them} next time?",
            '{visits} ended without an order. What was the reason {at}, and how will you turn {it} next visit?',
            'You walked out of {outlets} with no order. What objection did you hear, and what will you say differently?',
            'No order from {outlets} you called on. What stopped {each} buying, and what is your offer for next time?',
        ],
        'lppc' => [
            'Your orders averaged {lppc}. Which two lines will you add to every order tomorrow, and how will you open that conversation?',
            'At {lppc} an order, the baskets are thin. Which two extra lines will you push tomorrow, and to which outlets?',
            'Your average order carried {lppc} against a benchmark of {bench}. What will you suggest at the counter to add more?',
            '{lppc} per order today. Which lines are your outlets buying from competitors that you could take over?',
        ],
        'focus' => [
            'You sold no {lines}. Was it stock, price, or the conversation? Which outlets will take it tomorrow?',
            '{lines} did not move today. Was the outlet stocked, was it price, or did you not ask? Who will you pitch it to tomorrow?',
            'Not a single case of {lines} today. What is blocking it, and which three outlets will you start with tomorrow?',
            'Zero {lines} on your orders. Stock, price or pitch: which was it, and who will buy it tomorrow?',
        ],
        'quiet' => [
            'There is no activity from you since {time}. Where were you, and if you were selling, why has the app not synced?',
            'The SFA has nothing from you after {time}. Were you out selling? If so, what is stopping the sync?',
            'Your last SFA activity was at {time}. What have you been doing since, and is the app working on your phone?',
        ],
        'callsale' => [
            '{orders} taken without a check-in. Was {which}? If not, what stopped you checking in at the outlet?',
            'I see {count} with no check-in. If it was a call sale, just confirm; if you were at the outlet, why no check-in?',
            '{count} reached the SFA without a check-in. Call sale, or a visit you forgot to check in? Tell me which.',
        ],
        'sync' => [
            'Some of your orders reached the SFA hours late. What stops you syncing right after each visit?',
            'A few orders landed in the SFA hours after the visit. What gets in the way of syncing at the outlet?',
            'Your orders are syncing late. Is it network, data bundles or habit, and what will you do about it?',
        ],
        'offroute' => [
            'You asked to go off-route at {time} ({reason}). Which outlets did you see instead, and has your route plan been fixed?',
            'Off-route request at {time}: {reason}. Who did you sell to off the plan, and what needs to change in the route?',
            'At {time} you went off-route ({reason}). Was it worth it in orders, and does the route plan need correcting?',
        ],
        'focuspace' => [
            'You have {cases} cases of {line} against {target} for the day. Which outlets will take more, and how much each?',
            '{line} is at {cases} of {target} cases. Where on your route can you find the rest?',
            'Only {cases} of the {target} cases of {line} so far. Which shops usually take it, and did you ask them all?',
        ],
        'lapsed' => [
            '{n} of your regular outlets did not buy today, like {names}. What did they say, and when will you go back?',
            'Regulars missing today: {n}, including {names}. Did they still have stock, or did someone else sell to them?',
            '{n} shops that usually buy on this day did not, such as {names}. What happened there?',
        ],
        'aov' => [
            'Your average order was {aov} against {avg} across the region. What would make each order bigger?',
            'Orders averaged {aov}; the region averaged {avg}. Which outlets could take a bigger pack or more cases?',
            'At {aov} an order you are below the region ({avg}). What will you suggest to push each order up?',
        ],
        'early' => [
            'Your last check-out was {time}, with the day running to {end}. What happened in the afternoon?',
            'The day ended for you at {time}. Which outlets could you have fitted in before {end}?',
            'Last check-out {time}. Was the route finished, or were there outlets left to see before {end}?',
        ],
        'repeat' => [
            'You checked in {n} more times than the outlets you visited. Why go back to the same outlets?',
            '{n} of your check-ins were repeat visits to the same outlets. What were they for: delivery, payment or a second order?',
        ],
        'bigone' => [
            '{name} gave you {value}, {share} of your sales. Great order; what will you do to grow the other outlets the same way?',
            '{share} of your day came from one outlet, {name} ({value}). How do you make sure you are not relying on it?',
            'One big order: {name} at {value} ({share} of your sales). What made them buy that much, and who else could?',
        ],
        'newout' => [
            'You opened {n} today. How did you win {them}, and when will {they} order again?',
            '{n} bought from you for the first time in 60 days. What did you offer, and how will you keep {them}?',
        ],
        'leader' => [
            'You lead the {of} active reps in the region today. What would you tell the rep at the bottom?',
            'Number 1 of {of} in the region today. Which habit made the difference, so the team can copy it?',
        ],
        'bottom' => [
            'You are {rank} of {of} reps in the region on sales today. What are the top reps doing that you can copy tomorrow?',
            'Today you finished {rank} of {of} on sales. What held you back, and what help do you need?',
        ],
        'slowstart' => [
            'You checked in at {checkin} but your first order came at {first}. What happened at those first outlets?',
            'First check-in {checkin}, first order {first}. Why did the early outlets not buy?',
        ],
        'midgap' => [
            'Nothing sold between {from} and {to}. Where were you, and what slowed you down?',
            'No orders from {from} to {to}. Were you travelling, waiting, or at outlets that did not buy?',
        ],
        'shortday' => [
            'The SFA shows {work} of working time today. What cut the day short?',
            'Only {work} on the route today. What happened, and how will you make up the time?',
        ],
        'lateheavy' => [
            '{share} of your sales came after 3 PM. What would it take to close more before noon?',
            'Most of your day ({share} of sales) came after 3 PM. Which outlets could you see earlier?',
        ],
        'unplanned' => [
            'You made {extra} visits beyond your plan, and {bought} of {actual} outlets bought. Why the extra outlets?',
            '{extra} more visits than planned, but only {bought} of {actual} bought. Were the extra visits worth it?',
        ],
        'wrongroute' => [
            'You sold on {route} today, but your plan was {plan}. Who changed the route, and why?',
            "Today's orders came from {route}, not the planned {plan}. Is the route plan wrong?",
        ],
        'offroute2' => [
            'That is off-route on {days} days this week. Is the route plan wrong, or is something else going on?',
            'Off-route requests on {days} days in a row. What needs fixing in your route allocation?',
        ],
        'lowpervisit' => [
            'You average {mine} per visit; the region averages {avg}. Which outlets drag that down?',
            'Each visit is bringing in {mine} against {avg} for the region. How will you raise it?',
        ],
        'unlinked' => [
            'Your {orders} orders are not linked to any check-in in the SFA. Are you checking in before you take each order?',
            'The SFA shows no successful visits, yet you have {orders} orders. How are you entering them?',
        ],
        'afterout' => [
            'You checked out at {checkout}, but {n} orders went in between {from} and {to}. Were they taken at the outlets?',
            '{n} of your orders were entered after your last check-out ({checkout}). What stopped you entering them on the spot?',
        ],
        'beforein' => [
            '{n} orders went in from {from}, before your first check-in at {checkin}. Were these from yesterday, or phone orders?',
            'Orders were entered at {from}, before you checked in at {checkin}. Where did they come from?',
        ],
        'batch' => [
            'You entered {n} orders within {mins} minutes from {from}. Were you entering them in a batch later?',
            '{n} orders in {mins} minutes starting {from}. Were these taken at the outlets at that time?',
        ],
        'dupes' => [
            '{n} outlets have two orders today, such as {name}. Were those top-ups, or duplicates?',
            '{name} and others have more than one order today. Why split the order?',
        ],
        'pending' => [
            '{mine} of your order lines are still unverified, against {avg} in the region. Has the distributor delivered them?',
            'None of your orders are verified yet ({mine} pending). What is holding them up?',
        ],
        'tinyorders' => [
            'Almost every outlet bought, but orders averaged {aov} against {avg} in the region. Were you taking top-ups only?',
            'Great strike rate, small orders: {aov} each against {avg}. Which outlets could take more?',
        ],
        'singleline' => [
            '{single} of your {orders} orders had a single line. What stopped you adding a second?',
            'One-line orders: {single} of {orders}. Which line will you add to every order tomorrow?',
        ],
        'slowmorning' => [
            'By {at}, {n} of your first {visits} visits had not bought, but the day picked up. What changed?',
            'The morning was slow ({n} of {visits} early visits without an order). What do you do differently later in the day?',
        ],
        'succnoorder' => [
            '{n} visits were marked successful with no order. What made them successful?',
            'The SFA shows {n} successful visits without an order. What happened at those outlets?',
        ],
        'pieces' => [
            '{share} of what you sold went in pieces or rolls. Which outlets could take a full case?',
            'Nearly everything ({share}) was sold in pieces. Who could step up to cases?',
        ],
        'narrow' => [
            'You sold only {cats} today. Which category will you open tomorrow?',
            'Just {cats} on your orders. What else do your outlets need that you did not offer?',
        ],
        'partner' => [
            'You sold no {brands} today. Do your outlets stock them, and who could you offer them to?',
            'No partner brands ({brands}) on your orders. Which of your outlets would take them?',
        ],
        'regioncat' => [
            'The region sold {value} of {cat} this past week; you sold none. Why?',
            'You have not sold {cat} this week, while the region did {value}. Which outlets could take it?',
        ],
        'top10' => [
            'Only {bought} of your top {of} outlets bought this week. What about {names}?',
            '{names} are among your best outlets but have not bought this week. When will you see them?',
        ],
        'issue' => [
            'The issue logged on {date} is still open: {detail}. What has happened since?',
            'Still open since {date}: {detail}. What do you need to close it?',
        ],
        'weekconc' => [
            '{share} of your sales over {days} days came from {name}. How do you grow the smaller shops?',
            'One outlet, {name}, is {share} of your week. What happens if they stop ordering?',
        ],
        'monthpace' => [
            'Over the {days} days loaded this month you averaged {avg} a day against a {target} daily target. Where will the rest come from?',
            'Month so far: {avg} a day against {target}. Which days and outlets will close the gap?',
        ],
        'tpmonth' => [
            'TP + Serviettes is averaging {avg} cases a day over {days} days, against {target}. What is the plan?',
            'You need {target} cases of TP + Serviettes a day and are doing {avg}. Which outlets will take more?',
        ],
        'lppcweek' => [
            'Your LPPC target is {target} and you have averaged {lppc} over {days} days. Which two lines will you add?',
            'LPPC over {days} days: {lppc} against a target of {target}. What will you add to every order?',
        ],
        'projection' => [
            'At today\'s rate you will end the day at {proj} of target. Which three outlets can still lift that?',
            'You are heading for {proj} of target today. What can you still close before the day ends?',
        ],
        'rankdrop' => [
            'You were {then} on {day} and are {now} today. What changed?',
            'From {then} on {day} to {now} today in the region. What is different this week?',
        ],
        'again' => [
            'We have talked about {topic} on {n} days now. What is really in the way?',
            '{topic} has come up on {n} days now. What help do you need to fix it for good?',
        ],
        'samereason' => [
            'You have given {reason} as the reason on {n} days. Which outlets and products, so we can escalate it?',
            'That is {reason} again, on {n} days now. Give me the details and I will take it up.',
        ],
        'buddy' => [
            '{who} sold {cat} to {n} outlets today. Will you spend an hour with {who} tomorrow to see how?',
            '{who} is selling {cat} to {n} outlets a day. What could you learn from them?',
        ],
        'onething' => [
            'What one thing from your supervisor or distributor would add the most sales tomorrow?',
            'If you could fix one thing before tomorrow, what would it be, and who can help?',
        ],        'ahead' => [
            'You are ahead of pace. What did you do today that worked, and how will you teach it to a colleague?',
            "Good day: you're ahead of pace. What one thing made the difference, so the team can copy it?",
            'Ahead of pace today. Which outlet or move gave you the biggest win, and can you repeat it tomorrow?',
        ],
    ];

    /** Question order on a rep's card: the five most important go on the card, the rest under "more questions". */
    private const PRIORITY = [
        'nostart' => 0, 'offcover' => 0, 'challenge' => 1, 'down' => 1, 'gain' => 1, 'pace' => 2, 'projection' => 3, 'late' => 4, 'again' => 5, 'samereason' => 6,
        'slowstart' => 7, 'cover' => 8, 'noorder' => 9, 'unplanned' => 10, 'quiet' => 11, 'sync' => 12, 'afterout' => 13, 'beforein' => 14,
        'unlinked' => 15, 'offroute2' => 16, 'offroute' => 17, 'wrongroute' => 18, 'focus' => 19, 'basket' => 20, 'lppc' => 21, 'singleline' => 22,
        'tinyorders' => 23, 'aov' => 24, 'focuspace' => 25, 'tpmonth' => 26, 'monthpace' => 27, 'lppcweek' => 28, 'midgap' => 29, 'shortday' => 30,
        'early' => 31, 'lateheavy' => 32, 'slowmorning' => 33, 'lowpervisit' => 34, 'pieces' => 35, 'narrow' => 36, 'regioncat' => 37, 'partner' => 38,
        'lapsed' => 39, 'top10' => 40, 'issue' => 41, 'weekconc' => 42, 'bigone' => 43, 'repeat' => 44, 'batch' => 45, 'dupes' => 46,
        'succnoorder' => 47, 'pending' => 48, 'rankdrop' => 49, 'buddy' => 50, 'newout' => 51, 'ahead' => 52, 'leader' => 53, 'bottom' => 54,
        'topsku' => 55, 'onething' => 56,
    ];

    /** Groups for the question bank page. */
    public const GROUPS = [
        'Time on the route' => ['late', 'slowstart', 'midgap', 'shortday', 'early', 'lateheavy', 'quiet'],
        'Visits and route' => ['nostart', 'offcover', 'cover', 'unplanned', 'offroute', 'offroute2', 'wrongroute', 'lowpervisit', 'repeat', 'unlinked'],
        'Order entry' => ['sync', 'afterout', 'beforein', 'batch', 'dupes', 'pending', 'succnoorder'],
        'Sales and pace' => ['down', 'gain', 'pace', 'projection', 'ahead', 'leader', 'bottom', 'rankdrop'],
        'Conversion' => ['noorder', 'slowmorning', 'tinyorders', 'aov'],
        'Basket and range' => ['lppc', 'singleline', 'basket', 'topsku', 'focus', 'focuspace', 'pieces', 'narrow', 'partner', 'regioncat'],
        'Outlets' => ['lapsed', 'top10', 'issue', 'weekconc', 'bigone', 'newout'],
        'The month' => ['monthpace', 'tpmonth', 'lppcweek'],
        'Field challenges' => ['challenge'],
        'Follow-through' => ['again', 'samereason', 'buddy', 'onething'],
    ];

    /** What each question is about, when it is asked, and what the next day's follow-up checks: for the question bank page. */
    public const ABOUT = [
        'nostart' => ['Not started', 'The rep did not check in and has no status or leave in the SFA.', 'Answer kept on record.'],
        'challenge' => ['Challenge reported', 'The rep reported a problem in a status update today (anything except off day, leave or unwell), e.g. rain, traffic, outlets closed.', 'Answer on record; the challenge stays open as a case under Issues until it is resolved.'],
        'offcover' => ['Off, route not covered', 'The rep has an off status (sick, off day) and did not check in.', 'Answer kept on record.'],
        'down' => ['Down on yesterday', 'Sales at least KES 5K and 25% down on the day before at the same time.', 'Answer kept on record.'],
        'gain' => ['Up on yesterday', 'Sales at least KES 5K and 10% up on the day before at the same time.', 'Kept if the rep is at 90% of pace or better the next day.'],
        'pace' => ['Behind pace', 'Sales behind where they should be by now against the daily target.', 'Kept at 90% of pace or better; missed under 50% at close.'],
        'late' => ['Late first check-in', 'First check-in after the "first check-in by" time in Settings.', 'Kept if the next first check-in is on time.'],
        'cover' => ['Low coverage', 'Check-ins well behind the planned outlets for this time of day.', 'Kept if check-ins are on pace the next day.'],
        'noorder' => ['Visits without orders', 'Productivity below the 90% benchmark.', 'Kept if productivity is 90% or more the next day.'],
        'quiet' => ['No recent activity', 'Nothing in the SFA for longer than the active window.', 'Kept if orders sync on time the next day.'],
        'sync' => ['Late sync', 'Orders reached the SFA hours after the visit.', 'Kept if orders sync on time the next day.'],
        'offroute' => ['Off-route request', 'The rep raised an off-route request today.', 'Kept if there is no off-route request the next day.'],
        'focus' => ['Focus line not sold', 'No cases at all of a focus line.', 'Kept if the line sells the next day.'],
        'basket' => ['Cross-sell gap', 'Outlets bought one category but not its partner (toilet paper without serviettes, foil without cling film).', 'Kept if the rep sells the partner category the next day.'],
        'lppc' => ['Thin orders (LPPC)', 'Lines per productive call below the benchmark of 4.', 'Kept if LPPC reaches 4; open if it went up.'],
        'focuspace' => ['Focus line short', 'A focus line sold, but under half of where it should be against its target.', 'Kept if the line is on pace the next day.'],
        'lapsed' => ['Regulars who did not buy', 'At close: two or more outlets that bought on this weekday in the last 4 weeks did not buy.', 'Kept if any of the named outlets buy the next day.'],
        'aov' => ['Small orders', 'Average order under 60% of the region average (3 or more orders).', 'Kept if the average order reaches 60% of the region the next day.'],
        'early' => ['Day ended early', 'At close: last check-out more than 90 minutes before the selling day ends.', 'Kept if the next last check-out is later.'],
        'repeat' => ['Repeat check-ins', 'Three or more check-ins at outlets already visited that day.', 'Answer kept on record.'],
        'bigone' => ['One big outlet', 'One outlet gave 40% or more of the day\'s sales.', 'Answer kept on record.'],
        'newout' => ['New outlets', 'Outlets buying from the rep for the first time in 60 days (once there are 10 days of history).', 'Answer kept on record.'],
        'ahead' => ['Ahead of pace', 'Sales at or ahead of pace, and no "up on yesterday" question.', 'Answer kept on record.'],
        'leader' => ['Top of the region', 'Number 1 on sales among active reps in the region.', 'Answer kept on record.'],
        'bottom' => ['Bottom of the region', 'In the last two on sales among 5 or more active reps.', 'Answer kept on record.'],
        'topsku' => ['Best sellers', 'The rep sold, with no cross-sell gap to point at.', 'Answer kept on record.'],
        'slowstart' => ['Slow first order', 'First order 90+ minutes after the first check-in.', 'Kept if the next first order comes within an hour of check-in.'],
        'midgap' => ['Gap in the day', 'No order for 2+ hours in the middle of the day.', 'Answer kept on record.'],
        'shortday' => ['Short working day', 'At close: under 6 hours of working time in the SFA.', 'Answer kept on record.'],
        'lateheavy' => ['Sales left late', 'At close: 70%+ of the day\'s sales came after 3 PM.', 'Answer kept on record.'],
        'unplanned' => ['Visits beyond plan', '2+ more visits than planned, with productivity under the benchmark.', 'Answer kept on record.'],
        'wrongroute' => ['Off the planned route', 'Today\'s orders came from a route that is not on today\'s plan.', 'Answer kept on record.'],
        'offroute2' => ['Off-route again', 'Off-route requests on 2+ days in the last week.', 'Kept if there is no off-route request the next day.'],
        'lowpervisit' => ['Low sales per visit', 'Sales per visit under half the region\'s (5+ visits).', 'Answer kept on record.'],
        'unlinked' => ['Orders not linked to visits', 'The SFA shows no successful visits, yet there are 3+ orders.', 'Answer kept on record.'],
        'afterout' => ['Orders entered after check-out', '3+ orders entered more than 30 minutes after the last check-out.', 'Kept if no orders go in after check-out the next day.'],
        'beforein' => ['Orders before check-in', '2+ orders entered before the first check-in.', 'Kept if no orders go in before check-in the next day.'],
        'batch' => ['Orders entered in a batch', '8+ orders entered within 15 minutes.', 'Answer kept on record.'],
        'dupes' => ['Two orders from one outlet', '2+ outlets with more than one order on the same day.', 'Answer kept on record.'],
        'pending' => ['Orders not verified', 'At close: none of 20+ order lines verified, while 10%+ are verified across the region.', 'Answer kept on record.'],
        'tinyorders' => ['Many small orders', 'Productivity at the benchmark, but orders under half the region average.', 'Answer kept on record.'],
        'singleline' => ['Single-line orders', '60%+ of orders had one line (5+ orders).', 'Kept if under 40% of orders are single-line the next day.'],
        'slowmorning' => ['Slow morning', 'At the first report, half or more of 4+ visits had not bought; the day ended 80%+ productive.', 'Answer kept on record.'],
        'succnoorder' => ['Successful visits, no order', '2+ visits marked successful in the SFA with no order.', 'Answer kept on record.'],
        'pieces' => ['Selling pieces, not cases', '80%+ of order lines in pieces, rolls or strips.', 'Kept if under 80% the next day.'],
        'narrow' => ['Narrow range', 'Only 1–2 categories sold across 10+ lines.', 'Kept if 3+ categories sell the next day.'],
        'partner' => ['Partner brands not sold', 'No Dove, Kotex, Cow & Gate, Kleenex, Aptamil or Huggies, while they are 3%+ of region sales.', 'Kept if a partner brand sells the next day.'],
        'regioncat' => ['Category the region sells', 'A top region category (5%+ of the week) the rep has not sold in 7 days.', 'Answer kept on record.'],
        'top10' => ['Top outlets this week', 'Half or fewer of the rep\'s top 10 outlets (last 4 weeks) bought this week.', 'Answer kept on record.'],
        'issue' => ['Open issue', 'An issue for the rep from an earlier day is still open.', 'Answer kept on record.'],
        'weekconc' => ['One outlet carrying the week', 'One outlet is 40%+ of the rep\'s sales this week (2+ days).', 'Answer kept on record.'],
        'monthpace' => ['Month pace', 'Average daily sales over the days loaded this month under 80% of the daily target.', 'Answer kept on record.'],
        'tpmonth' => ['TP + Serviettes for the month', 'Average daily TP + Serviettes cases this month under 60% of the daily target.', 'Answer kept on record.'],
        'lppcweek' => ['LPPC over the week', 'LPPC over the week under 70% of the rep\'s LPPC target.', 'Answer kept on record.'],
        'projection' => ['Projected finish', 'During the day: projected to finish under 80% of target.', 'Answer kept on record.'],
        'rankdrop' => ['Dropping in the region', '3+ places lower than on the first day of the week.', 'Answer kept on record.'],
        'again' => ['Same problem again', 'A question the rep already answered on 2 earlier days comes up again.', 'Answer kept on record.'],
        'samereason' => ['Same reason again', 'The same reason (stock, price, credit…) given on 3+ days.', 'Answer kept on record.'],
        'buddy' => ['Learn from a colleague', 'A cross-sell gap where a colleague sold that category to 5+ outlets, twice as many.', 'Answer kept on record.'],
        'onething' => ['One thing for tomorrow', 'Every rep who worked, as the last question.', 'Answer kept on record.'],
    ];

    /** Every question kind with its wordings, in card order. */
    public static function catalog(): array
    {
        $out = [];
        foreach (self::PRIORITY as $kind => $p) {
            [$topic, $when, $check] = self::ABOUT[$kind];
            $group = '';
            foreach (self::GROUPS as $gname => $ks) {
                if (in_array($kind, $ks, true)) {
                    $group = $gname;
                }
            }
            $out[] = ['kind' => $kind, 'group' => $group, 'topic' => $topic, 'when' => $when, 'check' => $check, 'wordings' => self::ASK[$kind]];
        }

        return $out;
    }

    private static function nth(int $n): string
    {
        $s = ($n % 100 >= 11 && $n % 100 <= 13) ? 'th' : (['th', 'st', 'nd', 'rd'][$n % 10] ?? 'th');

        return $n.$s;
    }

    /**
     * One wording per rep, kind and day: steady through the day, and it moves on each day.
     * $seat is the rep's place in the alphabetical list, so reps next to each other never share a wording.
     */
    private static function ask(string $kind, array $vars, int $seat, string $day): string
    {
        $opts = self::ASK[$kind];
        $i = ($seat + crc32($kind) % 7 + intdiv((int) strtotime($day), 86400)) % count($opts);
        $pairs = [];
        foreach ($vars as $k => $v) {
            $pairs['{'.$k.'}'] = (string) $v;
        }

        return strtr($opts[$i], $pairs);
    }

    /** Which question a saved text is, and the figures in it, e.g. ['late', ['time' => '8:29 AM', 'start' => '8:00 AM']]. */
    public static function kindOf(string $q): ?array
    {
        static $res = null;
        if ($res === null) {
            $res = [];
            foreach (self::ASK as $kind => $opts) {
                foreach ($opts as $t) {
                    $re = preg_replace('/\\\\\{(\w+)\\\\\}/', '(?P<$1>.+?)', preg_quote($t, '/'));
                    $res[] = [$kind, '/^'.$re.'$/Ju'];
                }
            }
        }
        foreach ($res as [$kind, $re]) {
            if (preg_match($re, trim($q), $m)) {
                return [$kind, array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY)];
            }
        }

        return null;
    }

    /** 'TISHU POA TP EMB. WRAP. 40S SINGLES WHITE' -> 'Tishu Poa TP Emb. Wrap. 40s Singles White' */
    private static function sku(string $p): string
    {
        return preg_replace_callback('/\b(Tp|Kg|Ml|Cm|Sku)\b/', fn ($m) => strtoupper($m[0]), ucwords(strtolower(trim($p))));
    }

    private static function list(array $names, int $max = 3): string
    {
        $more = count($names) - $max;

        return implode(', ', array_slice($names, 0, $max)).($more > 0 ? " and $more more" : '');
    }

    /** @param array $ctx reps (all in region), areas (from Metrics), settings, elapsed, as_of_label, closing, next_label, issues, focus_lines */
    public static function build(array $ctx): array
    {
        $out = ['areas' => [], 'reps' => []];
        foreach ($ctx['areas'] as $a) {
            $members = array_values(array_filter($ctx['reps'], fn ($r) => $a['level'] === 'region' || $r['subregion'] === $a['area']));
            $out['areas'][$a['area']] = self::area($a, $members, $ctx);
        }
        $keys = array_column($ctx['reps'], 'key');
        sort($keys);
        $ctx['seats'] = array_flip($keys);
        // region figures the rep questions compare against
        $act = array_filter($ctx['reps'], fn ($x) => $x['actual_visits'] > 0);
        $visits = array_sum(array_column($act, 'actual_visits'));
        $ctx['region_spv'] = $visits ? array_sum(array_column($act, 'sales')) / $visits : null;
        $lines = $valid = $partner = $sales = 0;
        $rc = [];
        $leaders = [];
        foreach ($act as $x) {
            $g = $x['signals'] ?? null;
            if ($g) {
                $lines += $g['lines'];
                $valid += ($g['valid_share'] ?? 0) * $g['lines'];
                $partner += $g['partner_value'];
                foreach ($g['recent_cats'] as $c => $v) {
                    $rc[$c] = ($rc[$c] ?? 0) + $v;
                }
            }
            $sales += $x['sales'];
            // a colleague away in the next few days is not someone to shadow
            foreach (empty($x['away_soon']) ? ($x['basket']['categories'] ?? []) : [] as $c => $n) {
                if (! isset($leaders[$c]) || $n > $leaders[$c]['outlets']) {
                    $leaders[$c] = ['key' => $x['key'], 'rep' => $x['rep'], 'outlets' => $n];
                }
            }
        }
        $ctx['region_valid'] = $lines ? $valid / $lines : null;
        $ctx['region_partner'] = $sales ? $partner / $sales : 0;
        arsort($rc);
        $rcTotal = array_sum($rc);
        $ctx['region_cats'] = array_filter(array_slice($rc, 0, 6, true), fn ($v) => $rcTotal && $v / $rcTotal >= 0.05);
        $ctx['cat_leaders'] = $leaders;
        $ord = array_sum(array_column($ctx['reps'], 'orders'));
        $ctx['region_aov'] = $ord ? array_sum(array_map(fn ($x) => $x['orders'] ? $x['sales'] : 0, $ctx['reps'])) / $ord : null;
        foreach ($ctx['reps'] as $r) {
            $out['reps'][$r['key']] = self::rep($r, $ctx);
        }

        return $out;
    }

    private static function verdict(?float $vsPace, int $problems, bool $notActive): array
    {
        if ($notActive) {
            return ['Not started', 'act'];
        }
        if ($vsPace !== null && $vsPace >= 0.9 && $problems <= 1) {
            return ['Strong day', 'good'];
        }
        if ($vsPace !== null && $vsPace < 0.5) {
            return ['Needs support', 'act'];
        }

        return ['Mixed day', 'watch'];
    }

    /** "Up KES 40K (+12%) on the same time Mon 9 Nov" for sales, plus productivity and LPPC moves. */
    private static function versus(array $now, ?array $then, string $label, bool &$up): ?string
    {
        if (! $then || ! isset($then['sales'])) {
            return null;
        }
        $d = $now['sales'] - $then['sales'];
        $up = $d >= 0;
        // Ignore moves too small to matter.
        if (abs($d) < 1000 || ($then['sales'] > 0 && abs($d) / $then['sales'] < 0.05)) {
            return null;
        }
        $pctTxt = $then['sales'] > 0 ? ' ('.($d >= 0 ? '+' : '').round($d / $then['sales'] * 100).'%)' : '';
        $bits = [($d >= 0 ? 'Sales up ' : 'Sales down ').self::kes(abs($d)).$pctTxt." on $label"];
        if (($now['productivity'] ?? null) !== null && ($then['productivity'] ?? null) !== null && abs($now['productivity'] - $then['productivity']) >= 0.05) {
            $bits[] = 'productivity '.self::pct($then['productivity']).' → '.self::pct($now['productivity']);
        }
        if (($now['lppc'] ?? null) !== null && ($then['lppc'] ?? null) !== null && abs($now['lppc'] - $then['lppc']) >= 0.3) {
            $bits[] = 'LPPC '.round($then['lppc'], 1).' → '.round($now['lppc'], 1);
        }

        return implode('; ', $bits).'.';
    }

    private static function area(array $a, array $reps, array $ctx): array
    {
        $th = $ctx['settings']['thresholds'];
        $el = $ctx['elapsed'];
        $when = $ctx['closing'] ? 'today' : 'so far today';
        $active = array_values(array_filter($reps, fn ($r) => $r['actual_visits'] > 0));
        $pos = $imp = $qs = [];

        // headline
        $head = $a['daily_target']
            ? "{$a['area']} booked ".self::kes($a['sales']).", ".self::pct($a['achievement'])." of the ".self::kes($a['daily_target'])." target, "
                .($ctx['closing'] ? 'at close.' : 'with '.self::pct($el).' of the day gone; at this rate it closes near '.self::kes($a['projected_sales']).' ('.self::pct($a['projected_achievement']).').')
            : "{$a['area']} booked ".self::kes($a['sales'])." $when.";

        // positives
        if ($a['achievement_vs_pace'] !== null && $a['achievement_vs_pace'] >= $th['achievement']['good']) {
            $pos[] = 'On pace: '.self::pct($a['achievement']).' of target with '.self::pct($el).' of the day gone.';
        }
        if ($a['reps_total'] && $a['reps_active'] === $a['reps_total']) {
            $pos[] = "Every rep checked in ({$a['reps_active']} of {$a['reps_total']}).";
        }
        if ($a['productivity'] !== null && $a['productivity'] >= $th['productivity']['good']) {
            $pos[] = 'Productivity '.self::pct($a['productivity']).', at or above the '.self::pct($th['productivity']['good'])." benchmark: {$a['productive_calls']} of {$a['actual_visits']} visits bought.";
        }
        if ($a['lppc'] !== null && $a['lppc'] >= $th['lppc']['good']) {
            $pos[] = 'LPPC '.round($a['lppc'], 1).', at or above the benchmark of '.$th['lppc']['good'].'.';
        }
        usort($active, fn ($x, $y) => $y['sales'] <=> $x['sales']);
        if ($active) {
            $t = $active[0];
            $pos[] = "Top seller {$t['rep']} with ".self::kes($t['sales']).($t['achievement'] !== null ? ' ('.self::pct($t['achievement']).' of target)' : '').'.';
        }
        $ahead = array_values(array_filter($active, fn ($r) => ($r['achievement_vs_pace'] ?? 0) >= 1));
        if (count($ahead) > 1 || ($ahead && ($ahead[0]['key'] !== ($active[0]['key'] ?? null)))) {
            $pos[] = count($ahead).' '.(count($ahead) === 1 ? 'rep' : 'reps').' ahead of pace: '.self::list(array_column($ahead, 'rep')).'.';
        }
        foreach ($ctx['focus_lines'] as $fl) {
            $f = $a['focus'][$fl] ?? null;
            if ($f && $f['achievement'] !== null && $f['tone'] === 'good') {
                $pos[] = "$fl on track: ".round($f['cases'], 1).' cases, '.self::pct($f['achievement']).' of target.';
            } elseif ($f && $active && ! $f['not_sold_by']) {
                $pos[] = "Every active rep sold $fl.";
            }
        }

        if (! empty($ctx['compare'])) {
            $up = true;
            $line = self::versus($a, $ctx['compare']['areas'][$a['area']] ?? null, $ctx['compare_label'], $up);
            if ($line) {
                $up ? array_unshift($pos, $line) : $imp[] = $line;
            }
        }

        // improvements
        if ($a['pace_gap'] !== null && $a['pace_gap'] < 0) {
            $imp[] = self::kes(-$a['pace_gap']).' behind pace ('.self::pct($a['achievement_vs_pace']).' of where sales should be by now).';
        }
        // reps on leave are not "not started"
        // Challenges reps report in status updates are not listed in the region summary (the user found it noise there);
        // they stay on each rep's card and as cases under Issues.
        $notActive = array_values(array_filter($reps, fn ($r) => $r['actual_visits'] === 0 && empty($r['on_leave'])));
        if ($notActive) {
            $imp[] = count($notActive).' '.(count($notActive) === 1 ? 'rep' : 'reps').' not started: '.self::list(array_column($notActive, 'rep')).'.';
        }
        $away = array_values(array_filter($reps, fn ($r) => ! empty($r['on_leave'])));
        if ($away) {
            $imp[] = 'On leave: '.self::list(array_map(fn ($r) => $r['rep'].($r['leave']['approved'] ? '' : ' (not yet approved)'), $away), 5).'. Plan cover for their outlets.';
        }
        if ($a['checkin_rate'] !== null && ($a['tone_checkin_rate'] ?? '') !== 'good') {
            $imp[] = "Coverage: {$a['actual_visits']} of {$a['planned_visits']} planned visits (".self::pct($a['checkin_rate']).').';
        }
        if ($a['productivity'] !== null && $a['productivity'] < $th['productivity']['good']) {
            $imp[] = 'Productivity '.self::pct($a['productivity']).', below the '.self::pct($th['productivity']['good']).' benchmark: '.($a['actual_visits'] - min($a['productive_calls'], $a['actual_visits'])).' visits ended without an order.';
        }
        if ($a['lppc'] !== null && $a['lppc'] < $th['lppc']['good']) {
            $imp[] = 'LPPC '.round($a['lppc'], 1).', below the benchmark of '.$th['lppc']['good'].': orders are thin.';
        }
        foreach ($ctx['focus_lines'] as $fl) {
            $f = $a['focus'][$fl] ?? null;
            if ($f && $f['not_sold_by']) {
                $imp[] = "$fl not sold by ".self::list($f['not_sold_by']).'.';
            }
        }
        $quiet = array_column(array_filter($reps, fn ($r) => $r['quiet']), 'rep');
        $late = array_column(array_filter($reps, fn ($r) => $r['late_sync']), 'rep');
        if ($quiet) {
            $imp[] = 'No recent activity (idle or not synced): '.self::list($quiet).'.';
        }
        if ($late) {
            $imp[] = 'Orders reaching the SFA late: '.self::list($late).'.';
        }
        if (($a['issues_overdue'] ?? 0) > 0) {
            $imp[] = "{$a['issues_overdue']} ".($a['issues_overdue'] === 1 ? 'case is' : 'cases are').' past deadline.';
        }

        // team questions for the manager's huddle
        if ($a['pace_gap'] !== null && $a['pace_gap'] < 0) {
            $qs[] = 'We are '.self::kes(-$a['pace_gap']).' behind pace. Which reps and which outlets will close that gap '.($ctx['closing'] ? 'tomorrow' : 'by '.$ctx['next_label']).'?';
        }
        if ($a['productivity'] !== null && $a['productivity'] < $th['productivity']['good']) {
            $qs[] = ($a['actual_visits'] - $a['productive_calls']).' visits ended without an order. What were the top three reasons, and what is the answer to each?';
        }
        if ($notActive) {
            $qs[] = 'Why did '.self::list(array_column($notActive, 'rep')).' not start, and who covered their outlets?';
        }
        if ($ahead) {
            $qs[] = 'What did '.$ahead[0]['rep'].' do today that the rest of the team can copy tomorrow?';
        }
        [$verdict, $tone] = self::verdict($a['achievement_vs_pace'], count($imp), false);

        return ['headline' => $head, 'verdict' => $verdict, 'tone' => $tone, 'positives' => $pos, 'improvements' => $imp, 'questions' => array_slice($qs, 0, 4)];
    }

    private static function rep(array $r, array $ctx): array
    {
        $th = $ctx['settings']['thresholds'];
        $el = $ctx['elapsed'];
        $pos = $imp = $qs = [];
        $first = $r['first_checkin'] ? Ingest::toMin($r['first_checkin']) : null;
        $missed = array_keys(array_filter($r['focus'], fn ($f) => ! $f['cases']));
        $kinds = [];
        $ask = function (string $kind, array $v = []) use ($r, $ctx, &$kinds) {
            $q = self::ask($kind, $v, $ctx['seats'][$r['key']] ?? 0, $ctx['day'] ?? date('Y-m-d'));
            $kinds[$q] = $kind;

            return $q;
        };
        $checkinBy = Ingest::toMin($ctx['settings']['first_checkin_by'] ?? '09:00');

        if ($r['actual_visits'] === 0 && $r['leave']) {
            $lv = $r['leave'];
            // pending requests count as leave too; the card says when the SFA hasn't approved it yet
            $imp = ["{$r['planned_visits']} planned outlets need cover while {$r['rep']} is away."];
            if (! $lv['approved']) {
                $who = $r['leave_pending']['supervisor'] ?? null;
                $imp[] = ($who ? "Ask {$who} (ASM / RSM)" : 'Ask the ASM / RSM').' to approve or decline the request in the SFA today. A declined request brings the target back on the next upload.';
            }

            return ['headline' => "{$r['rep']} is on ".strtolower($lv['category'])." ({$lv['dates']})"
                .($lv['approved'] ? ($lv['approved_by'] ? ", approved by {$lv['approved_by']}" : '') : ', requested in the SFA and not yet approved').'.',
                'verdict' => 'On leave', 'tone' => 'none', 'positives' => [], 'improvements' => $imp, 'questions' => []];
        }
        if ($r['actual_visits'] === 0) {
            $reason = $r['status_note'] ? ' ('.$r['status_note']['category'].($r['status_note']['notes'] ? ': '.$r['status_note']['notes'] : '').')' : '';
            $imp[] = "Did not check in$reason. {$r['planned_visits']} planned outlets were not visited".($r['daily_target'] ? ' and the '.self::kes($r['daily_target']).' target was not worked' : '').'.';
            $qs[] = $ask($r['status_note'] ? 'offcover' : 'nostart', ['planned' => $r['planned_visits'].($r['planned_visits'] === 1 ? ' outlet' : ' outlets')]);
            if ($c = $r['challenges'][0] ?? null) {
                $qs[] = $ask('challenge', ['note' => mb_strimwidth($c['notes'], 0, 90, '…'), 'time' => $c['time'] ?: 'today']);
            }

            return ['headline' => "{$r['rep']} did not work the route today$reason.", 'verdict' => 'Not started', 'tone' => 'act', 'positives' => [], 'improvements' => $imp, 'questions' => $qs];
        }

        // positives
        if ($r['achievement_vs_pace'] !== null && $r['achievement_vs_pace'] >= 1) {
            $pos[] = 'Ahead of pace: '.self::pct($r['achievement']).' of target with '.self::pct($el).' of the day gone.';
        } elseif ($r['achievement_vs_pace'] !== null && $r['achievement_vs_pace'] >= $th['achievement']['good']) {
            $pos[] = 'Close to pace: '.self::pct($r['achievement_vs_pace']).' of where sales should be by now.';
        }
        if ($r['sales_rank'] && $r['sales_rank'] <= 3) {
            $pos[] = "Number {$r['sales_rank']} of {$r['active_in_region']} in the region on sales (".self::kes($r['sales']).').';
        }
        if ($first !== null && $first <= $checkinBy) {
            $pos[] = ($first <= $checkinBy - 30 ? 'Early start' : 'On time').': first check-in at '.Metrics::clock($r['first_checkin']).'.';
        }
        if ($r['productivity'] !== null && $r['productivity'] >= $th['productivity']['good']) {
            $pos[] = 'Productivity '.self::pct($r['productivity']).', at or above the '.self::pct($th['productivity']['good'])." benchmark: {$r['productive_calls']} of {$r['actual_visits']} visits bought.";
        }
        if ($r['lppc'] !== null && $r['lppc'] >= $th['lppc']['good']) {
            $pos[] = 'LPPC '.round($r['lppc'], 1).', at or above the benchmark of '.$th['lppc']['good'].' lines per productive call.';
        }
        if (! $missed && $r['orders']) {
            $pos[] = 'Sold every focus line.';
        }
        if ($r['outlets_bought'] >= 5) {
            $pos[] = "{$r['outlets_bought']} outlets bought, averaging ".self::kes($r['avg_order_value']).' an order.';
        }
        if ($r['orders'] && ! $r['late_sync'] && ! $r['quiet']) {
            $pos[] = 'Orders reached the SFA on time.';
        }

        $gained = false;
        if (! empty($ctx['compare'])) {
            $up = true;
            $then = $ctx['compare']['reps'][$r['key']] ?? null;
            $line = self::versus($r, $then, $ctx['compare_label'], $up);
            if ($line) {
                $up ? array_unshift($pos, $line) : $imp[] = $line;
            }
            if ($line && $up && $then && $r['sales'] - $then['sales'] >= 5000 && ($r['sales'] - $then['sales']) / max(1, $then['sales']) >= 0.1) {
                $qs[] = $ask('gain', ['gain' => self::kes($r['sales'] - $then['sales']), 'when' => $ctx['compare_label']]);
                $gained = true;
            }
            if ($line && ! $up && $then && $then['sales'] - $r['sales'] >= 5000 && ($r['sales'] - $then['sales']) / max(1, $then['sales']) <= -0.25) {
                $qs[] = $ask('down', ['gap' => self::kes($then['sales'] - $r['sales']), 'when' => $ctx['compare_label']]);
            }
        }

        // improvements and the questions that go with them
        $gapNow = $r['pace_gap'] !== null && $r['pace_gap'] < 0 ? -$r['pace_gap'] : 0;
        if ($gapNow) {
            $imp[] = self::kes($gapNow).' behind pace: '.self::pct($r['achievement']).' of the '.self::kes($r['daily_target']).' target.';
            $qs[] = $ask('pace', ['gap' => self::kes($gapNow), 'route' => $ctx['closing'] ? "tomorrow's" : "the rest of today's"]);
        }
        $byClock = Metrics::clock($ctx['settings']['first_checkin_by'] ?? '09:00');
        if ($first !== null && $first > $checkinBy) {
            $imp[] = 'Late start: first check-in at '.Metrics::clock($r['first_checkin']).", after $byClock.";
            $qs[] = $ask('late', ['time' => Metrics::clock($r['first_checkin']), 'start' => $byClock]);
        }
        if ($r['checkin_rate'] !== null && $r['tone_checkin_rate'] === 'act') {
            $imp[] = "Coverage: {$r['actual_visits']} of {$r['planned_visits']} planned outlets visited.";
            $qs[] = $ask('cover', ['done' => $r['actual_visits'], 'planned' => $r['planned_visits']]);
        }
        if ($r['productivity'] !== null && $r['productivity'] < $th['productivity']['good']) {
            $lost = $r['actual_visits'] - min($r['productive_calls'], $r['actual_visits']);
            $imp[] = 'Productivity '.self::pct($r['productivity']).', below the '.self::pct($th['productivity']['good'])." benchmark: $lost of {$r['actual_visits']} visits ended without an order.";
            $one = $lost === 1;
            $qs[] = $ask('noorder', ['outlets' => $lost.($one ? ' outlet' : ' outlets'), 'visits' => $lost.($one ? ' visit' : ' visits'),
                'each' => $one ? 'the shop' : 'each one', 'them' => $one ? 'it' : 'them', 'at' => $one ? 'at that outlet' : 'at each outlet', 'it' => $one ? 'it' : 'them']);
        }
        if ($r['lppc'] !== null && $r['lppc'] < $th['lppc']['good']) {
            $imp[] = 'LPPC '.round($r['lppc'], 1).', below the benchmark of '.$th['lppc']['good'].' lines per productive call'.($r['lppc_target'] ? ' (your target is '.round($r['lppc_target'], 1).')' : '').'.';
            $qs[] = $ask('lppc', ['lppc' => round($r['lppc'], 1).(round($r['lppc'], 1) == 1 ? ' line' : ' lines'), 'bench' => $th['lppc']['good']]);
        } elseif ($r['lppc'] === null && $r['actual_visits'] > 0) {
            $imp[] = 'LPPC: no orders yet, so nothing against the benchmark of '.$th['lppc']['good'].' lines per productive call.';
        }
        // best sellers, and the category that should go with them
        $b = $r['basket'] ?? null;
        if ($b && $b['top']) {
            $top = self::list(array_map(fn ($x) => self::sku($x['product']), array_slice($b['top'], 0, 2)), 2);
            if ($g = $b['gaps'][0] ?? null) {
                [$from, $to] = [strtolower($g['from']), strtolower($g['to'])];
                $imp[] = "Cross-sell: {$g['outlets']} of {$g['had']} outlets that bought $from took no $to.";
                $qs[] = $ask('basket', ['top' => $top, 'n' => $g['outlets'], 'from' => $from, 'to' => $to]);
            } else {
                $qs[] = $ask('topsku', ['top' => $top]);
            }
        }
        if ($missed) {
            $imp[] = 'No '.implode(' or ', $missed).' sold.';
            $qs[] = $ask('focus', ['lines' => implode(' or ', $missed)]);
        }
        // focus lines sold, but well short of where they should be against target
        foreach ($r['focus'] as $name => $f) {
            if ($f['cases'] > 0 && $f['target'] && $el > 0.2 && $f['cases'] / ($f['target'] * $el) < $th['focus']['watch']) {
                $imp[] = "$name: ".round($f['cases'], 1).' of '.round($f['target'], 1).' cases for the day.';
                $qs[] = $ask('focuspace', ['line' => $name, 'cases' => round($f['cases'], 1), 'target' => round($f['target'], 1)]);
                break;
            }
        }
        if ($r['quiet']) {
            $imp[] = 'Nothing in the SFA since '.Metrics::clock($r['last_activity']).' (idle, or the app has not synced).';
            $qs[] = $ask('quiet', ['time' => Metrics::clock($r['last_activity'])]);
        }
        if ($r['late_sync']) {
            $imp[] = "{$r['late_sync']['orders']} ".($r['late_sync']['orders'] === 1 ? 'order' : 'orders').' reached the SFA hours after the visit.';
            $qs[] = $ask('sync');
        }
        if ($or = $r['off_route'][0] ?? null) {
            $imp[] = 'Off-route request at '.Metrics::clock($or['time']).($or['reason'] ? ': '.$or['reason'] : '').'.';
            $qs[] = $ask('offroute', ['time' => Metrics::clock($or['time']), 'reason' => $or['reason'] ?: 'no reason given']);
        }
        $o = $r['outlets'] ?? null;
        // regular outlets (bought on this weekday in the last 4 weeks) that didn't buy: only once the day is done
        if ($o && $ctx['closing'] && $o['regulars'] >= 3 && $o['lapsed'] >= 2) {
            $names = self::list(array_map(fn ($n) => self::sku((string) $n), $o['lapsed_names']), 3);
            $imp[] = "{$o['lapsed']} regular outlets did not buy today, e.g. $names.";
            $qs[] = $ask('lapsed', ['n' => $o['lapsed'], 'names' => $names]);
        }
        // average order value well under the region's
        $regionAov = $ctx['region_aov'] ?? null;
        if ($regionAov && $r['avg_order_value'] && $r['orders'] >= 3 && $r['avg_order_value'] < 0.6 * $regionAov) {
            $imp[] = 'Average order '.self::kes($r['avg_order_value']).' against '.self::kes($regionAov).' across the region.';
            $qs[] = $ask('aov', ['aov' => self::kes($r['avg_order_value']), 'avg' => self::kes($regionAov)]);
        }
        // finished early: last check-out well before the end of the selling day
        $endMin = Ingest::toMin($ctx['settings']['day_end']);
        if ($ctx['closing'] && ! empty($r['last_checkout']) && Ingest::toMin($r['last_checkout']) < $endMin - 90) {
            $imp[] = 'Day ended early: last check-out at '.Metrics::clock($r['last_checkout']).'.';
            $qs[] = $ask('early', ['time' => Metrics::clock($r['last_checkout']), 'end' => Metrics::clock($ctx['settings']['day_end'])]);
        }
        // checked in more than once at the same outlets
        if ($r['actual_visits'] - $r['unique_visits'] >= 3) {
            $n = $r['actual_visits'] - $r['unique_visits'];
            $imp[] = "$n repeat check-ins at outlets already visited today.";
            $qs[] = $ask('repeat', ['n' => $n]);
        }
        // one outlet carrying the day
        if ($o && $o['top'] && $o['top']['share'] !== null && $o['top']['share'] >= 0.4 && $r['outlets_bought'] >= 3) {
            $qs[] = $ask('bigone', ['name' => self::sku($o['top']['name']), 'share' => self::pct($o['top']['share']), 'value' => self::kes($o['top']['value'])]);
        }
        if ($o && $o['new'] > 0) {
            $pos[] = "{$o['new']} new ".($o['new'] === 1 ? 'outlet' : 'outlets').' bought for the first time in 60 days.';
            $qs[] = $ask('newout', ['n' => $o['new'].($o['new'] === 1 ? ' new outlet' : ' new outlets'), 'them' => $o['new'] === 1 ? 'it' : 'them', 'they' => $o['new'] === 1 ? 'it' : 'they']);
        }
        if ($r['achievement_vs_pace'] !== null && $r['achievement_vs_pace'] >= 1 && ! $gained) {
            $qs[] = $ask('ahead');
        }
        $act = $r['active_in_region'] ?? 0;
        if ($r['sales_rank'] === 1 && $act >= 3) {
            $qs[] = $ask('leader', ['of' => $act]);
        } elseif ($r['sales_rank'] && $act >= 5 && $r['sales_rank'] >= $act - 1) {
            $qs[] = $ask('bottom', ['rank' => self::nth($r['sales_rank']), 'of' => $act]);
        }
        if (! empty($r['away_soon'])) {
            $imp[] = $r['away_soon'].': plan cover for the route while '.explode(' ', $r['rep'])[0].' is away.';
        }
        // challenges the rep reported in a status update today: always shown, and always asked about
        foreach ($r['challenges'] ?? [] as $i => $c) {
            $imp[] = 'Reported in the SFA'.($c['time'] ? " at {$c['time']}" : '').': "'.$c['notes'].'"'.($c['tags'] ? ' ('.strtolower(implode(', ', $c['tags'])).')' : '').'.';
            if ($i === 0) {
                $qs[] = $ask('challenge', ['note' => mb_strimwidth($c['notes'], 0, 90, '…'), 'time' => $c['time'] ?: 'today']);
            }
        }
        // more questions from the day's signals: timing, entry habits, basket shape, outlets, the month, past answers
        $g = $r['signals'] ?? null;
        if ($g) {
            $pct = fn ($v) => self::pct($v);
            $hm = fn (int $m) => intdiv($m, 60).'h '.str_pad((string) ($m % 60), 2, '0', STR_PAD_LEFT).'m';
            if ($g['first_order_wait'] !== null && $g['first_order_wait'] >= 90) {
                $imp[] = 'First order at '.$g['first_order'].', '.$hm($g['first_order_wait']).' after the first check-in.';
                $qs[] = $ask('slowstart', ['checkin' => Metrics::clock($r['first_checkin']), 'first' => $g['first_order']]);
            }
            if ($g['mid_gap']) {
                $qs[] = $ask('midgap', ['from' => $g['mid_gap']['from'], 'to' => $g['mid_gap']['to']]);
            }
            if ($ctx['closing'] && $g['work_mins'] !== null && $g['work_mins'] < 360) {
                $imp[] = 'Short day: '.$hm($g['work_mins']).' working time in the SFA.';
                $qs[] = $ask('shortday', ['work' => $hm($g['work_mins'])]);
            }
            if ($ctx['closing'] && $g['late_share'] !== null && $g['late_share'] >= 0.7) {
                $qs[] = $ask('lateheavy', ['share' => $pct($g['late_share'])]);
            }
            if ($r['actual_visits'] - $r['planned_visits'] >= 2 && $r['productivity'] !== null && $r['productivity'] < $th['productivity']['good']) {
                $qs[] = $ask('unplanned', ['extra' => $r['actual_visits'] - $r['planned_visits'], 'bought' => min($r['productive_calls'], $r['actual_visits']), 'actual' => $r['actual_visits']]);
            }
            if ($g['route_today'] && $g['plan_routes'] && ! in_array($g['route_today'], $g['plan_routes'], true)) {
                $imp[] = "Sold on {$g['route_today']}; today's plan was {$g['plan_routes'][0]}.";
                $qs[] = $ask('wrongroute', ['route' => $g['route_today'], 'plan' => $g['plan_routes'][0]]);
            }
            if ($g['off_days'] >= 2) {
                $qs = array_values(array_filter($qs, fn ($q) => ($kinds[$q] ?? '') !== 'offroute'));
                $qs[] = $ask('offroute2', ['days' => $g['off_days']]);
            }
            $spv = $ctx['region_spv'] ?? null;
            if ($spv && $r['actual_visits'] >= 5 && $r['orders'] > 0 && $r['sales'] / $r['actual_visits'] < 0.5 * $spv) {
                $qs[] = $ask('lowpervisit', ['mine' => self::kes($r['sales'] / $r['actual_visits']), 'avg' => self::kes($spv)]);
            }
            if ($g['sfa_productive'] === 0 && $g['successful_visits'] === 0 && $r['orders'] >= 3) {
                $imp[] = "{$r['orders']} orders, but none linked to a check-in in the SFA.";
                $qs[] = $ask('unlinked', ['orders' => $r['orders']]);
            }
            if ($g['after_out'] && $g['after_out']['n'] >= 3) {
                $a = $g['after_out'];
                $imp[] = "{$a['n']} orders entered after the last check-out ({$a['checkout']}).";
                $qs[] = $ask('afterout', ['n' => $a['n'], 'from' => $a['from'], 'to' => $a['to'], 'checkout' => $a['checkout']]);
            }
            if ($g['before_in'] && $g['before_in']['n'] >= 2) {
                $qs[] = $ask('beforein', ['n' => $g['before_in']['n'], 'from' => $g['before_in']['from'], 'checkin' => $g['before_in']['checkin']]);
            }
            if ($g['batch'] && ! $g['after_out']) {
                $qs[] = $ask('batch', ['n' => $g['batch']['n'], 'mins' => $g['batch']['mins'], 'from' => $g['batch']['from']]);
            }
            if ($g['dupes'] && $g['dupes']['n'] >= 2) {
                $qs[] = $ask('dupes', ['n' => $g['dupes']['n'], 'name' => self::sku($g['dupes']['name'])]);
            }
            $rv = $ctx['region_valid'] ?? null;
            if ($ctx['closing'] && $g['valid_share'] !== null && $g['valid_share'] == 0 && $g['lines'] >= 20 && $rv >= 0.1) {
                $qs[] = $ask('pending', ['mine' => $pct(1 - $g['valid_share']), 'avg' => $pct(1 - $rv)]);
            }
            $raov = $ctx['region_aov'] ?? null;
            if ($raov && $r['avg_order_value'] && $r['orders'] >= 3 && $r['productivity'] !== null && $r['productivity'] >= $th['productivity']['good'] && $r['avg_order_value'] < 0.5 * $raov) {
                $qs = array_values(array_filter($qs, fn ($q) => ($kinds[$q] ?? '') !== 'aov'));
                $qs[] = $ask('tinyorders', ['aov' => self::kes($r['avg_order_value']), 'avg' => self::kes($raov)]);
            }
            if ($g['orders'] >= 5 && $g['single'] / $g['orders'] >= 0.6) {
                $imp[] = "{$g['single']} of {$g['orders']} orders had a single line.";
                $qs[] = $ask('singleline', ['single' => $g['single'], 'orders' => $g['orders']]);
            }
            if ($g['early'] && $g['early']['productive'] / $g['early']['check_ins'] <= 0.5 && $r['productivity'] !== null && $r['productivity'] >= 0.8) {
                $qs[] = $ask('slowmorning', ['n' => $g['early']['check_ins'] - $g['early']['productive'], 'visits' => $g['early']['check_ins'], 'at' => $g['early']['at']]);
            }
            if ($g['successful_visits'] - $g['sfa_productive'] >= 2) {
                $qs[] = $ask('succnoorder', ['n' => $g['successful_visits'] - $g['sfa_productive']]);
            }
            if ($g['lines'] >= 10 && $g['unit_share'] >= 0.8) {
                $imp[] = $pct($g['unit_share']).' of order lines were in pieces or rolls, not cases.';
                $qs[] = $ask('pieces', ['share' => $pct($g['unit_share'])]);
            }
            if ($g['lines'] >= 10 && count($g['cats_today']) <= 2) {
                $imp[] = 'Only '.strtolower(implode(' and ', $g['cats_today'])).' sold today.';
                $qs[] = $ask('narrow', ['cats' => strtolower(implode(' and ', $g['cats_today']))]);
            }
            if (($ctx['region_partner'] ?? 0) >= 0.03 && $g['partner_value'] == 0 && $r['sales'] >= 20000) {
                $qs[] = $ask('partner', ['brands' => 'Dove, Kotex or Cow & Gate']);
            }
            if ($g['lines'] >= 30) {
                foreach ($ctx['region_cats'] ?? [] as $cat => $v) {
                    if (empty($g['recent_cats'][$cat])) {
                        $qs[] = $ask('regioncat', ['cat' => strtolower($cat), 'value' => self::kes($v)]);
                        break;
                    }
                }
            }
            if ($g['top10'] && $g['top10']['bought'] <= $g['top10']['of'] / 2) {
                $t = $g['top10'];
                $qs[] = $ask('top10', ['bought' => $t['bought'], 'of' => $t['of'], 'names' => self::list(array_map(fn ($n) => self::sku((string) $n), $t['missing']), 3)]);
            }
            if ($g['issue']) {
                $qs[] = $ask('issue', ['date' => date('D j M', strtotime($g['issue']['day'])), 'detail' => $g['issue']['detail'] ?: $g['issue']['type']]);
            }
            if ($g['week_top'] && $g['week_top']['share'] >= 0.4) {
                $qs[] = $ask('weekconc', ['name' => self::sku($g['week_top']['name']), 'share' => $pct($g['week_top']['share']), 'days' => $g['week_top']['days']]);
            }
            $m = $g['month'];
            if ($m['days'] >= 2 && $r['daily_target'] && $m['avg_sales'] < 0.8 * $r['daily_target']) {
                $imp[] = "Month so far ({$m['days']} days loaded): ".self::kes($m['avg_sales']).' a day against a '.self::kes($r['daily_target']).' daily target.';
                $qs[] = $ask('monthpace', ['days' => $m['days'], 'avg' => self::kes($m['avg_sales']), 'target' => self::kes($r['daily_target'])]);
            }
            $tpT = $r['focus']['TP + Serviettes']['target'] ?? null;
            if ($m['days'] >= 2 && $tpT && $m['avg_tp'] < 0.6 * $tpT) {
                $qs[] = $ask('tpmonth', ['avg' => round($m['avg_tp'], 1), 'target' => round($tpT, 1), 'days' => $m['days']]);
            }
            if ($g['week_lppc'] && $r['lppc_target'] && ! in_array('lppc', $kinds, true) && $g['week_lppc']['lppc'] < 0.7 * $r['lppc_target']) {
                $qs[] = $ask('lppcweek', ['lppc' => round($g['week_lppc']['lppc'], 1), 'target' => round($r['lppc_target'], 1), 'days' => $g['week_lppc']['days']]);
            }
            if (! $ctx['closing'] && $el >= 0.3 && $r['projected_achievement'] !== null && $r['projected_achievement'] < 0.8) {
                $qs[] = $ask('projection', ['proj' => $pct($r['projected_achievement'])]);
            }
            if ($g['rank_then'] && $r['sales_rank'] && $r['sales_rank'] - $g['rank_then']['rank'] >= 3) {
                $qs[] = $ask('rankdrop', ['then' => self::nth($g['rank_then']['rank']), 'now' => self::nth($r['sales_rank']), 'day' => date('l', strtotime($g['rank_then']['day']))]);
            }
            // the same problem, answered on two earlier days, and still here today
            $seen = [];
            foreach ($g['answers'] as $a) {
                $k2 = self::kindOf($a['question'])[0] ?? null;
                if ($k2) {
                    $seen[$k2][$a['day']] = true;
                }
            }
            foreach (array_unique(array_values($kinds)) as $k2) {
                if (count($seen[$k2] ?? []) >= 2 && isset(self::ABOUT[$k2])) {
                    $qs[] = $ask('again', ['topic' => strtolower(self::ABOUT[$k2][0]), 'n' => count($seen[$k2])]);
                    break;
                }
            }
            // the same reason given on three or more days
            $reasons = [];
            foreach ($g['answers'] as $a) {
                foreach (Coaching::tags($a['answer']) as $t) {
                    $reasons[$t][$a['day']] = true;
                }
            }
            foreach ($reasons as $t => $ds) {
                if (count($ds) >= 3) {
                    $qs[] = $ask('samereason', ['reason' => strtolower($t), 'n' => count($ds)]);
                    break;
                }
            }
            // a colleague who sells the missing category well
            if ($gap = $r['basket']['gaps'][0] ?? null) {
                $mine = $r['basket']['categories'][$gap['to']] ?? 0;
                $best = $ctx['cat_leaders'][$gap['to']] ?? null;
                if ($best && $best['key'] !== $r['key'] && $best['outlets'] >= 5 && $best['outlets'] >= 2 * max(1, $mine)) {
                    $qs[] = $ask('buddy', ['who' => explode(' ', $best['rep'])[0], 'n' => $best['outlets'], 'cat' => strtolower($gap['to'])]);
                }
            }
            $qs[] = $ask('onething');
        }
        // most important first; the top five go on the card, the rest under "more questions"
        usort($qs, fn ($a, $b) => (self::PRIORITY[$kinds[$a] ?? ''] ?? 99) <=> (self::PRIORITY[$kinds[$b] ?? ''] ?? 99));
        [$verdict, $tone] = self::verdict($r['achievement_vs_pace'], count($imp), false);
        $head = "{$r['rep']} booked ".self::kes($r['sales'])
            .($r['daily_target'] ? ' ('.self::pct($r['achievement']).' of target)' : '')
            ." from {$r['orders']} ".($r['orders'] === 1 ? 'order' : 'orders').", visiting {$r['actual_visits']} of {$r['planned_visits']} outlets.";

        return ['headline' => $head, 'verdict' => $verdict, 'tone' => $tone, 'positives' => $pos, 'improvements' => $imp, 'questions' => array_slice($qs, 0, 5), 'more_questions' => array_slice($qs, 5), 'kinds' => array_map(fn ($q) => $kinds[$q] ?? '', $qs)];
    }
}
