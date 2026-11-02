import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { TopBar } from '@/components/events/top-bar';
import { goBack } from '@/components/groups/group-parts';
import { fonts, GUTTER, rally, shadow, type } from '@/constants/event-theme';
import { createGroup, DESC_MAX, describeError, NAME_MAX, NAME_MIN, TYPE_META, TYPES, type GroupType } from '@/lib/groups/api';

// Create Group: name, type, optional description. On success, opens the new group.
export default function CreateGroupScreen() {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupType, setGroupType] = useState<GroupType | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null); // e.g. "name already exists"
  const [nameTaken, setNameTaken] = useState(false);

  const trimmed = name.trim();
  const nameError =
    trimmed.length < NAME_MIN ? `Give your group a name (at least ${NAME_MIN} characters).` : trimmed.length > NAME_MAX ? `Keep the name to ${NAME_MAX} characters or fewer.` : nameTaken ? 'A group with that name already exists. Try another.' : null;
  const typeError = groupType ? null : 'Choose what kind of group this is.';
  const descError = description.length > DESC_MAX ? `Keep the description to ${DESC_MAX} characters or fewer.` : null;

  async function submit() {
    if (saving) return;
    setSubmitted(true);
    setServerError(null);
    if (nameError || typeError || descError || !groupType) return;
    setSaving(true);
    try {
      const group = await createGroup({ name: trimmed, description: description.trim(), type: groupType });
      router.replace({ pathname: '/groups/[id]', params: { id: group.id, created: '1' } });
    } catch (err) {
      const failure = describeError(err);
      if (failure.code === 'name-taken') setNameTaken(true);
      else setServerError(failure.message);
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <TopBar title="Create Group" onBack={goBack} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.label}>
          Group name <Text style={{ color: rally.primaryContainer }}>*</Text>
        </Text>
        <TextInput
          style={[styles.input, submitted && nameError ? styles.inputError : null]}
          value={name}
          onChangeText={(t) => {
            setName(t);
            setNameTaken(false);
          }}
          placeholder="e.g. Hokies Intramural Soccer"
          placeholderTextColor={rally.onSurfaceVariant}
          maxLength={NAME_MAX + 10}
          accessibilityLabel="Group name"
        />
        {(submitted || nameTaken) && !!nameError && <Text style={styles.error}>{nameError}</Text>}

        <Text style={[styles.label, { marginTop: 18 }]}>
          Type <Text style={{ color: rally.primaryContainer }}>*</Text>
        </Text>
        <View style={{ gap: 8 }}>
          {TYPES.map((t) => {
            const active = groupType === t;
            return (
              <Pressable
                key={t}
                style={[styles.typeCard, active && styles.typeCardActive]}
                onPress={() => setGroupType(t)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}>
                <View style={[styles.typeIcon, active && { backgroundColor: rally.primaryContainer }]}>
                  <MaterialIcons name={TYPE_META[t].icon} size={22} color={active ? rally.white : rally.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.typeTitle}>{TYPE_META[t].longLabel}</Text>
                  <Text style={styles.hint}>{TYPE_META[t].blurb}</Text>
                </View>
                <MaterialIcons name={active ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={active ? rally.primaryContainer : rally.outlineVariant} />
              </Pressable>
            );
          })}
        </View>
        {submitted && !!typeError && <Text style={styles.error}>{typeError}</Text>}

        <View style={styles.labelRow}>
          <Text style={styles.label}>Description</Text>
          <Text style={[styles.hint, description.length > DESC_MAX && { color: rally.error }]}>
            {description.length}/{DESC_MAX}
          </Text>
        </View>
        <TextInput
          style={[styles.input, styles.textarea, descError ? styles.inputError : null]}
          value={description}
          onChangeText={setDescription}
          placeholder="What is this group about? When and where do you meet?"
          placeholderTextColor={rally.onSurfaceVariant}
          multiline
          textAlignVertical="top"
          accessibilityLabel="Description"
        />
        {!!descError && <Text style={styles.error}>{descError}</Text>}

        {!!serverError && (
          <View style={styles.banner} accessibilityRole="alert">
            <MaterialIcons name="error-outline" size={18} color={rally.error} />
            <Text style={[styles.error, { flex: 1, marginTop: 0 }]}>{serverError}</Text>
          </View>
        )}

        <Pressable style={[styles.submit, saving && { opacity: 0.7 }]} onPress={submit} disabled={saving} accessibilityRole="button">
          {saving ? <ActivityIndicator color={rally.white} /> : <MaterialIcons name="check" size={20} color={rally.white} />}
          <Text style={styles.submitText}>{saving ? 'Creating…' : 'Create Group'}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: rally.surface },
  scroll: { paddingHorizontal: GUTTER, paddingTop: 16, paddingBottom: 40 },
  label: { ...type.labelMd, color: rally.onSurface, marginBottom: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 0 },
  hint: { ...type.labelSm, color: rally.onSurfaceVariant, fontFamily: fonts.regular },
  input: {
    ...type.bodyMd,
    color: rally.onSurface,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: rally.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: rally.cardBorder,
  },
  textarea: { height: 110, paddingTop: 12, marginTop: 6 },
  inputError: { borderColor: rally.error, backgroundColor: rally.errorContainer },
  error: { ...type.labelMd, color: rally.error, marginTop: 6 },
  typeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, backgroundColor: rally.surfaceContainerLowest, borderWidth: 1.5, borderColor: rally.cardBorder },
  typeCardActive: { borderColor: rally.primaryContainer, backgroundColor: rally.primaryFixed },
  typeIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: rally.primaryFixed, alignItems: 'center', justifyContent: 'center' },
  typeTitle: { ...type.titleMd, color: rally.onSurface },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, backgroundColor: rally.errorContainer, marginTop: 16 },
  submit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14, backgroundColor: rally.primaryContainer, marginTop: 24, ...shadow.md },
  submitText: { ...type.titleMd, color: rally.white, fontFamily: fonts.bold },
});
