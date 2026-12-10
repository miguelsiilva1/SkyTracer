-- SkyTracer: daily statistics (US15).
--
-- Computed from the stored positions (course receiver only) of one day in the Lisbon time zone,
-- so the database returns a few hundred bytes instead of the day's positions. A flight is an
-- aircraft with a callsign; its airline comes from the cached route, or else from the callsign's
-- ICAO prefix (three letters followed by a digit). Readings beyond what an airliner can do
-- (above 60,000 ft, faster than 700 kt) are decoding errors and are left out of the records.

create function public.daily_stats(p_day date, p_tz text default 'Europe/Lisbon')
returns jsonb
language sql
stable
set search_path = ''
as $$
    with day_positions as (
        select p.hex, p.ts, nullif(trim(p.callsign), '') as callsign, p.altitude_ft, p.speed_kt
        from public.position p
        where p.ts >= (p_day::timestamp at time zone p_tz)
          and p.ts < ((p_day + 1)::timestamp at time zone p_tz)
    ),
    flights as (
        select distinct d.hex, d.callsign
        from day_positions d
        where d.callsign is not null
    ),
    flight_airlines as (
        select coalesce(r.airline_icao, substring(f.callsign from '^([A-Z]{3})[0-9]')) as icao,
               r.airline_name, r.airline_iata
        from flights f
        left join public.flight_route r on r.callsign = f.callsign and r.status = 'ok'
    ),
    airlines as (
        select fa.icao, max(fa.airline_name) as name, max(fa.airline_iata) as iata, count(*) as flights
        from flight_airlines fa
        where fa.icao is not null
        group by fa.icao
        order by flights desc, fa.icao
        limit 10
    ),
    highest as (
        select d.hex, d.callsign, d.ts, d.altitude_ft
        from day_positions d
        where d.altitude_ft is not null and d.altitude_ft <= 60000
        order by d.altitude_ft desc, d.ts
        limit 1
    ),
    fastest as (
        select d.hex, d.callsign, d.ts, d.speed_kt
        from day_positions d
        where d.speed_kt is not null and d.speed_kt <= 700
        order by d.speed_kt desc, d.ts
        limit 1
    ),
    hours as (
        select extract(hour from (d.ts at time zone p_tz))::int as hour, count(distinct d.hex) as aircraft
        from day_positions d
        group by 1
    ),
    record as (
        select 'highest' as kind, h.hex, h.callsign, h.ts, h.altitude_ft::real as value from highest h
        union all
        select 'fastest', f.hex, f.callsign, f.ts, f.speed_kt from fastest f
    )
    select jsonb_build_object(
        'day', p_day,
        'time_zone', p_tz,
        'positions', (select count(*) from day_positions),
        'aircraft', (select count(distinct hex) from day_positions),
        'flights', (select count(*) from flights),
        'top_airlines', coalesce((select jsonb_agg(jsonb_build_object('icao', a.icao, 'iata', a.iata, 'name', a.name, 'flights', a.flights)
                                                   order by a.flights desc, a.icao) from airlines a), '[]'::jsonb),
        'records', coalesce((select jsonb_object_agg(r.kind, jsonb_build_object(
                                 'hex', r.hex, 'callsign', r.callsign, 'ts', r.ts, 'value', r.value,
                                 'registration', a.registration, 'icao_type', a.icao_type, 'type_name', a.type_name,
                                 'airline_name', fr.airline_name))
                             from record r
                             left join public.aircraft a on a.hex = r.hex
                             left join public.flight_route fr on fr.callsign = r.callsign and fr.status = 'ok'), '{}'::jsonb),
        'hourly', (select jsonb_agg(jsonb_build_object('hour', g.hour, 'aircraft', coalesce(h.aircraft, 0)) order by g.hour)
                   from generate_series(0, 23) as g(hour)
                   left join hours h on h.hour = g.hour)
    );
$$;

-- Only the backend (secret key) calls it; the tables already deny every other client through RLS.
revoke execute on function public.daily_stats(date, text) from public, anon, authenticated;
grant execute on function public.daily_stats(date, text) to service_role;
