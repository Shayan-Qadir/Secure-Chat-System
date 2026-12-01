import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { StatusBar, SafeAreaView } from 'react-native';

// Import contexts
import { AuthProvider } from './src/contexts/AuthContext';
import { SocketProvider } from './src/contexts/SocketContext';
import { ChatProvider } from './src/contexts/ChatContext';

// Import screens
import SplashScreen from './src/screens/SplashScreen';
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import Setup2FAScreen from './src/screens/Setup2FAScreen';
import ChatListScreen from './src/screens/ChatListScreen';
import ChatScreen from './src/screens/ChatScreen';
import SettingsScreen from './src/screens/SettingsScreen';

const Stack = createStackNavigator();

const App = () => {
  return (
    <NavigationContainer>
      <SafeAreaView style={{ flex: 1 }}>
        <StatusBar barStyle="dark-content" />
        <AuthProvider>
          <SocketProvider>
            <ChatProvider>
              <Stack.Navigator initialRouteName="Splash">
                <Stack.Screen 
                  name="Splash" 
                  component={SplashScreen} 
                  options={{ headerShown: false }}
                />
                <Stack.Screen 
                  name="Login" 
                  component={LoginScreen} 
                  options={{ headerShown: false }}
                />
                <Stack.Screen 
                  name="Register" 
                  component={RegisterScreen} 
                  options={{ headerTitle: 'Create Account' }}
                />
                <Stack.Screen 
                  name="Setup2FA" 
                  component={Setup2FAScreen} 
                  options={{ headerTitle: 'Set Up 2FA' }}
                />
                <Stack.Screen 
                  name="ChatList" 
                  component={ChatListScreen}
                  options={{ headerTitle: 'Secure Chat', headerLeft: null }} 
                />
                <Stack.Screen 
                  name="Chat" 
                  component={ChatScreen}
                  options={({ route }) => ({ headerTitle: route.params.username })} 
                />
                <Stack.Screen 
                  name="Settings" 
                  component={SettingsScreen}
                  options={{ headerTitle: 'Settings' }} 
                />
              </Stack.Navigator>
            </ChatProvider>
          </SocketProvider>
        </AuthProvider>
      </SafeAreaView>
    </NavigationContainer>
  );
}

export default App;
