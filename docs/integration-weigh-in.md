# Weigh-ins from a smart scale

A scale's readings can reach openNutrition by itself, without typing: Home Assistant (with its Withings,
Garmin, Xiaomi, Eufy or Renpho integration), an iPhone Shortcut that reads Apple Health, or any script.
All of them use one endpoint and a personal token that can add weigh-ins and nothing else.

People with only a phone who also use openGym already get their **weight**: the scale's app saves it to
Apple Health or Health Connect, openGym reads it there, and the openGym link copies it here. Body fat
does not take that road (openGym keeps body composition from the phone on the phone), so for body fat
use one of the ways below.

## 1. A token

Settings → Connected apps → New token. Name it (`Home Assistant`), switch on **Add weigh-ins** and only
that, and copy the token (`on_…`). It is shown once. It cannot read your diary, your weight or anything
else, and Settings revokes it at any time.

## 2. The endpoint

`POST /api/v1/integration/weigh-in` with `Authorization: Bearer on_…` and a JSON body:

| Field      | What it is                                                                 |
| ---------- | -------------------------------------------------------------------------- |
| `weight`   | body weight, in `unit`                                                     |
| `unit`     | `kg` (the default) or `lb`; also the unit of `fatMass` and `leanMass`      |
| `bodyFat`  | percent (`18.4`); `"18.4%"` and a fraction (`0.184`) are read the same way  |
| `fatMass`  | fat mass, when the scale sends that instead of a percentage                |
| `leanMass` | lean (fat-free) mass, the same                                             |
| `date`     | `YYYY-MM-DD`, the day it belongs to. Send it: without it the server uses the time zone in your settings, or UTC |

Send at least a weight or a body fat. Numbers may come as text (`"82.4"`), as Home Assistant templates
send them; `"unknown"`, `"unavailable"`, `""` and `null` count as not sent, so a sensor that is away
does not fail the whole weigh-in.

The answer:

```json
{ "date": "2026-12-28", "weight": "saved", "weightKg": 82.4, "bodyFat": 18.4 }
```

`weight` is `saved`, `none` (none was sent) or `kept`: a weight you typed in yourself that day is never
replaced, and `weightKg` is then yours. A scale's second reading on the same day replaces its first.
Body fat is saved as that day's body-fat measurement. Errors answer 400 with a `code`
(`invalid_weight` outside 20–400 kg, `invalid_body_fat` outside 2–75 %, `invalid_date` for a day still
to come, `nothing_to_save`); 403 means the token lacks the scope; at most 60 weigh-ins an hour.

```sh
curl -X POST https://nutrition.example.com/api/v1/integration/weigh-in \
  -H "Authorization: Bearer on_…" -H "Content-Type: application/json" \
  -d '{"weight": 181.6, "unit": "lb", "bodyFat": 18.4, "date": "2026-12-28"}'
```

## Home Assistant

Add the scale's integration first (Settings → Devices & services; for Withings, the **Withings**
integration). It creates sensors such as `sensor.withings_weight` and `sensor.withings_fat_ratio`; the
names on your system follow your Withings profile, so look them up under the device.

In `secrets.yaml`:

```yaml
opennutrition_token: "Bearer on_…"
```

In `configuration.yaml` (restart Home Assistant afterwards):

```yaml
rest_command:
  opennutrition_weigh_in:
    url: https://nutrition.example.com/api/v1/integration/weigh-in
    method: POST
    headers:
      authorization: !secret opennutrition_token
    content_type: application/json
    payload: >-
      {"weight": "{{ weight }}", "unit": "{{ unit }}", "bodyFat": "{{ body_fat }}", "date": "{{ date }}"}
```

And an automation (Settings → Automations → Create → Edit in YAML):

```yaml
alias: openNutrition weigh-in
description: Sends each new weigh-in from the scale to openNutrition
triggers:
  - trigger: state
    entity_id: sensor.withings_weight
conditions:
  - condition: template
    value_template: "{{ trigger.to_state.state not in ['unknown', 'unavailable'] }}"
actions:
  # the body fat sensor updates a moment after the weight
  - delay: "00:00:30"
  - action: rest_command.opennutrition_weigh_in
    data:
      weight: "{{ states('sensor.withings_weight') }}"
      unit: "{{ 'lb' if state_attr('sensor.withings_weight', 'unit_of_measurement') in ['lb', 'lbs'] else 'kg' }}"
      body_fat: "{{ states('sensor.withings_fat_ratio') }}"
      date: "{{ now().date() }}"
mode: queued
```

Home Assistant shows weights in pounds when its unit system is US customary; the `unit` line follows
whatever the sensor says. Several people on one scale each have their own Withings sensors: one
automation and one token per person.

## iPhone: a Shortcut

Shortcuts → Automation → New → **Time of Day** (after your usual weigh-in, say 9:00, daily) → Run
Immediately. Actions:

1. **Find Health Samples** where Type is *Weight*, sorted by Start Date, latest first, limit 1.
2. **Find Health Samples** where Type is *Body Fat Percentage*, the same.
3. **Get Details of Health Sample**: *Value* of each of the two, so the body gets plain numbers.
4. **Get Details of Health Sample**: *Start Date* of the weight, then **Format Date** on it, custom
   format `yyyy-MM-dd`. The day is the weigh-in's own, so a day without one only sends the last again,
   to the day it belongs to.
5. **Get Contents of URL**: the endpoint above, Method *POST*, header `Authorization` = `Bearer on_…`,
   Request Body *JSON* with `weight` (the weight's value), `unit` (`lb` or `kg`, as Health shows your
   weight), `bodyFat` (the body fat's value) and `date` (the formatted start date).

Health keeps body fat as a fraction; the endpoint reads `0.184` as 18.4 %. Withings, Eufy, Renpho and
most other scale apps save to Apple Health, so this works for any of them.
