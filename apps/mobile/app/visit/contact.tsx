/**
 * Editing the contact who received the team.
 *
 * The person lives in the entity Contacts registry (`entity-contacts/`), and that is where
 * they are changed — the visit only keeps the link. So saving is a PATCH
 * of the contact, and "remove from this visit" is a PATCH of the visit without their id: the
 * record keeps existing for the next visits.
 */
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, View } from "react-native";

import { endpoints, EntityContact, EntityContactDraft, TechnicalVisit } from "@/api";
import { useAuth } from "@/auth/AuthContext";
import { Button, ContactForm, Loading, Screen, Text } from "@/components";
import { useAsync } from "@/hooks/useAsync";
import { useEntityContactTypes } from "@/hooks/useEntityContacts";
import { useSync } from "@/offline/SyncProvider";
import { usePermissions } from "@/permissions/usePermissions";
import { useTheme } from "@/theme";
import { contactIdsOf, normalizeContactDraft } from "@/utils/visit-contacts";

const toDraft = (contact: EntityContact): EntityContactDraft => ({
  name: contact.name,
  type_id: contact.type_id ?? null,
  phone: contact.phone ?? "",
  email: contact.email ?? "",
});

export default function VisitContactScreen() {
  const { id, contact_id: contactId } = useLocalSearchParams<{ id?: string; contact_id: string }>();
  const { activeWorkspace } = useAuth();
  const slug = activeWorkspace?.slug;
  const router = useRouter();
  const { online } = useSync();
  const { can } = usePermissions();
  const { colors, spacing } = useTheme();

  const contact = useAsync<EntityContact | null>(
    () => (slug && contactId ? endpoints.entityContacts.get(slug, contactId) : Promise.resolve(null)),
    [slug, contactId],
  );
  const visit = useAsync<TechnicalVisit | null>(
    () => (slug && id ? endpoints.visits.get(slug, id) : Promise.resolve(null)),
    [slug, id],
  );
  const { types } = useEntityContactTypes(slug);

  const [draft, setDraft] = useState<EntityContactDraft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (contact.data) setDraft(toDraft(contact.data));
  }, [contact.data]);

  // Editing the record follows the permission of whoever opens requests (same rule as the
  // server); removing from the visit is a visit edit.
  const canEdit = can("createIntake") && online;
  const canUnlink = can("manageVisits") && online;

  const save = async () => {
    if (!slug || !contactId || !draft) return;
    if (!draft.name.trim()) {
      Alert.alert("Name required", "Enter the name of the contact who received the team.");
      return;
    }
    setSaving(true);
    try {
      await endpoints.entityContacts.update(slug, contactId, normalizeContactDraft(draft));
      router.back();
    } catch {
      Alert.alert("Error", "Could not save the contact.");
    } finally {
      setSaving(false);
    }
  };

  const unlink = async () => {
    if (!slug || !id || !contactId) return;
    setSaving(true);
    try {
      await endpoints.visits.update(slug, id, {
        contact_ids: contactIdsOf(visit.data).filter((c) => c !== contactId),
      });
      router.back();
    } catch {
      Alert.alert("Error", "Could not remove the contact from this visit.");
    } finally {
      setSaving(false);
    }
  };

  const confirmUnlink = () =>
    Alert.alert("Remove from this visit", "The contact stays in the entity record.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: unlink },
    ]);

  if (contact.loading && !contact.data) return <Loading />;
  if (!contact.data || !draft) return <Screen><Text>Contact not found.</Text></Screen>;

  return (
    <Screen scroll>
      <Text variant="heading">Edit contact</Text>
      {contact.data.entity_name ? <Text variant="secondary">{contact.data.entity_name}</Text> : null}

      <ContactForm types={types} value={draft} onChange={setDraft} />

      {!online ? (
        <View style={{ gap: spacing.xs }}>
          <Text variant="tertiary" color={colors.pending}>
            Offline — a connection is needed to change the contact record.
          </Text>
        </View>
      ) : null}

      <Button title="Save contact" onPress={save} loading={saving} disabled={!canEdit} />
      {id ? (
        <Button title="Remove from this visit" variant="danger" onPress={confirmUnlink} disabled={!canUnlink || saving} />
      ) : null}
    </Screen>
  );
}
