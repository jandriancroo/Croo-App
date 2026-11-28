ALTER TABLE public.checklist_items
  DROP CONSTRAINT IF EXISTS checklist_items_equipment_type_check;
ALTER TABLE public.checklist_items
  ADD CONSTRAINT checklist_items_equipment_type_check
  CHECK (equipment_type IN ('freezer', 'refrigerator', 'walk_in', 'line', 'hot_holding', 'reheating', 'tempering_freezer'));

UPDATE public.checklist_items AS item
SET equipment_type = 'tempering_freezer'
FROM public.checklists AS checklist
WHERE checklist.id = item.checklist_id
  AND checklist.location_id = '79456db0-c817-464e-a849-bca44f8d6f34'::uuid
  AND item.id IN (
    '050a2560-be80-47dc-967a-b2b250cfafb9'::uuid,
    '3142332c-667b-4140-8ddd-9507985ee491'::uuid,
    '49de6fc4-a64d-4ca7-8aef-555c39012466'::uuid,
    'bb66e8fd-246c-4409-b219-05e8b6026869'::uuid,
    '30b51b45-7c18-4a27-9988-bc2fdc4d2e69'::uuid,
    '0b32e41a-edb5-484b-97cf-a8457890be69'::uuid,
    '3aacd36f-1c31-474b-9345-ebe3a6bda641'::uuid,
    '0c98d502-8cdd-466f-8d88-676d61099fca'::uuid,
    'af21f099-a6d4-473d-b368-6ff4334bd988'::uuid
  );