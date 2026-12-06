/**
 * Choosing the entity contacts: marks who is already registered and, when whoever
 * received the team does not exist yet, registers them right there. "Contact" is the name of the
 * record; inside the visit that contact is called the visit contact.
 * The sheet only presents — loading the list and saving is up to the screen that uses it.
 */
import { Check, UserPlus } from "lucide-react-native";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { ApiError, EntityContact, EntityContactDraft, EntityContactType } from "@/api";
import { useTheme } from "@/theme";
import { contactSubtitle, matchesContact } from "@/utils/visit-contacts";
import { ContactForm } from "./ContactForm";
import { SheetContainer } from "./Sheet";
import { Button, Divider, Input, Loading, Row, Text } from "./ui";

function ContactRow({
  contact,
  selected,
  disabled,
  onPress,
}: {
  contact: EntityContact;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors, spacing } = useTheme();
  const subtitle = contactSubtitle(contact);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        backgroundColor: pressed ? colors.surfaceSunken : "transparent",
        opacity: disabled ? 0.6 : 1,
      })}
    >
      <Row align="space-between">
        <View style={{ flex: 1 }}>
          <Text weight={selected ? "bold" : "regular"}>{contact.name}</Text>
          {subtitle ? <Text variant="tertiary">{subtitle}</Text> : null}
        </View>
        {selected ? <Check size={18} color={colors.primary} /> : null}
      </Row>
    </Pressable>
  );
}

export function ContactSheet({
  visible,
  contacts,
  types,
  selectedIds,
  defaultTypeId,
  loading,
  busy,
  canCreate,
  emptyHint,
  onToggle,
  onCreate,
  onClose,
}: {
  visible: boolean;
  contacts: EntityContact[];
  types: EntityContactType[];
  selectedIds: string[];
  defaultTypeId?: string | null;
  /** List still loading. */
  loading?: boolean;
  /** Link being saved by the screen — locks the list to avoid a double tap. */
  busy?: boolean;
  canCreate?: boolean;
  emptyHint?: string;
  onToggle: (contact: EntityContact) => void;
  onCreate: (draft: EntityContactDraft) => Promise<void>;
  onClose: () => void;
}) {
  const { colors, spacing } = useTheme();
  const [query, setQuery] = useState("");
  // Filled draft = registration mode; null = list mode.
  const [draft, setDraft] = useState<EntityContactDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) return;
    setQuery("");
    setDraft(null);
    setError(null);
  }, [visible]);

  const filtered = contacts.filter((c) => matchesContact(c, query));

  // What was already typed in the search is usually the name of whoever is not in the list.
  const startCreate = () => {
    setError(null);
    setDraft({ name: query.trim(), type_id: defaultTypeId ?? null, phone: "", email: "" });
  };

  const submit = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) {
      setError("Enter the contact name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCreate({ ...draft, name });
      setDraft(null);
      setQuery("");
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : "Could not register the contact.");
    } finally {
      setSaving(false);
    }
  };

  // A single sheet: switching Modal between list and registration would restart the animation.
  return (
    <SheetContainer visible={visible} title={draft ? "New contact" : "Contacts"} onClose={onClose}>
      {draft ? (
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}
          keyboardShouldPersistTaps="handled"
        >
          <ContactForm types={types} value={draft} onChange={setDraft} autoFocus />
          <Text variant="tertiary">It stays in the entity contact registry and can be reused in upcoming visits.</Text>
          {error ? <Text variant="secondary" color={colors.danger}>{error}</Text> : null}
          <Button title="Register and link" onPress={submit} loading={saving} />
          <Button title="Cancel" variant="ghost" onPress={() => setDraft(null)} disabled={saving} />
        </ScrollView>
      ) : (
        <>
          <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
            <Input
              value={query}
              onChangeText={setQuery}
              placeholder="Search by name, phone or email"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          <Divider />

          {loading && !contacts.length ? (
            <Loading />
          ) : (
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              {filtered.length ? (
                filtered.map((c, i) => (
                  <React.Fragment key={c.id}>
                    {i ? <Divider /> : null}
                    <ContactRow
                      contact={c}
                      selected={selectedIds.includes(c.id)}
                      disabled={busy}
                      onPress={() => onToggle(c)}
                    />
                  </React.Fragment>
                ))
              ) : (
                <View style={{ padding: spacing.lg }}>
                  <Text variant="secondary">{emptyHint ?? "No contact registered for this entity."}</Text>
                </View>
              )}
            </ScrollView>
          )}

          <Divider />
          <View style={{ padding: spacing.lg, gap: spacing.sm }}>
            {canCreate ? (
              <Button
                title="Register new contact"
                variant="secondary"
                icon={<UserPlus size={16} color={colors.text} />}
                onPress={startCreate}
              />
            ) : null}
            <Button title="Done" onPress={onClose} />
          </View>
        </>
      )}
    </SheetContainer>
  );
}
