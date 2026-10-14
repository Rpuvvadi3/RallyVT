import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { getSessionUser } from '@/lib/auth/session';

// App entry: logged in -> Events, otherwise -> Sign up / Log in.
// TODO: point this at the team's home page once it exists.
export default function Index() {
  const [target, setTarget] = useState<'/events' | '/auth' | null>(null);

  useEffect(() => {
    let active = true;
    getSessionUser().then((user) => {
      if (active) setTarget(user ? '/events' : '/auth');
    });
    return () => {
      active = false;
    };
  }, []);

  if (!target) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8f9fa' }}>
        <ActivityIndicator color="#861f41" />
      </View>
    );
  }
  return <Redirect href={target} />;
}
