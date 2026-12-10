-- "Guess the career" prompts must not contain the answer. Swap the job title for "They".
update public.questions
   set prompt = regexp_replace(prompt, '“(Nurses|Physicians|Physical therapists|Emergency teams) ', '“They ')
 where kind = 'career' and source = 'spark-finder'
   and prompt ~ '“(Nurses|Physicians|Physical therapists|Emergency teams) ';
