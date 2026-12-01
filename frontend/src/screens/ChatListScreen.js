import React, { useContext, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import AuthContext from '../contexts/AuthContext';
import SocketContext from '../contexts/SocketContext';
import ChatContext from '../contexts/ChatContext';

const ChatListScreen = () => {
  const navigation = useNavigation();
  const { user, logout } = useContext(AuthContext);
  const { onlineUsers, connected, socket } = useContext(SocketContext);
  const { chats } = useContext(ChatContext);

  // Navigation options
  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerButtons}>
          <TouchableOpacity 
            style={styles.headerButton}
            onPress={() => navigation.navigate('Settings')}
          >
            <Icon name="cog" size={24} color="#333" />
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={styles.headerButton}
            onPress={handleLogout}
          >
            <Icon name="logout" size={24} color="#333" />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation]);

  // Combine online users with existing chats
  const contacts = onlineUsers
    .filter(onlineUser => onlineUser.id !== user?.id) // exclude self
    .map(onlineUser => {
      const existingChat = chats[onlineUser.id];
      const lastMessage = existingChat?.messages?.length > 0 
        ? existingChat.messages[existingChat.messages.length - 1] 
        : null;
        
      return {
        id: onlineUser.id,
        username: onlineUser.username,
        online: true,
        lastMessage: lastMessage ? {
          content: lastMessage.content,
          timestamp: lastMessage.timestamp
        } : null
      };
    });
    
  // Add offline users who have chat history
  Object.keys(chats).forEach(userId => {
    if (!contacts.some(contact => contact.id === userId)) {
      const chat = chats[userId];
      const lastMessage = chat.messages.length > 0 
        ? chat.messages[chat.messages.length - 1] 
        : null;
        
      contacts.push({
        id: userId,
        username: chat.username,
        online: false,
        lastMessage: lastMessage ? {
          content: lastMessage.content,
          timestamp: lastMessage.timestamp
        } : null
      });
    }
  });

  const handleLogout = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        {
          text: 'Cancel',
          style: 'cancel'
        },
        {
          text: 'Logout',
          onPress: async () => {
            await logout();
            navigation.reset({
              index: 0,
              routes: [{ name: 'Login' }],
            });
          }
        }
      ]
    );
  };

  const handleChatSelect = (contact) => {
    navigation.navigate('Chat', {
      userId: contact.id,
      username: contact.username
    });
  };

  const renderContact = ({ item }) => (
    <TouchableOpacity 
      style={styles.contactItem}
      onPress={() => handleChatSelect(item)}
    >
      <View style={styles.avatarContainer}>
        <Text style={styles.avatarText}>
          {item.username.substring(0, 2).toUpperCase()}
        </Text>
        <View 
          style={[
            styles.statusIndicator, 
            item.online ? styles.onlineIndicator : styles.offlineIndicator
          ]} 
        />
      </View>
      
      <View style={styles.contactDetails}>
        <Text style={styles.contactName}>{item.username}</Text>
        {item.lastMessage ? (
          <Text style={styles.lastMessage} numberOfLines={1}>
            {item.lastMessage.content}
          </Text>
        ) : (
          <Text style={styles.noMessages}>No messages yet</Text>
        )}
      </View>
      
      {item.lastMessage && (
        <Text style={styles.timestamp}>
          {new Date(item.lastMessage.timestamp).toLocaleTimeString([], { 
            hour: '2-digit', 
            minute: '2-digit' 
          })}
        </Text>
      )}
    </TouchableOpacity>
  );
  
  return (
    <View style={styles.container}>
      {!connected && (
        <View style={styles.connectionWarning}>
          <Icon name="cloud-off-outline" size={20} color="#fff" />
          <Text style={styles.connectionWarningText}>
            Connecting to secure server...
          </Text>
        </View>
      )}
      
      {contacts.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Icon name="chat-outline" size={80} color="#ccc" />
          <Text style={styles.emptyText}>No contacts available</Text>
          <Text style={styles.emptySubText}>
            When other users come online, they'll appear here
          </Text>
        </View>
      ) : (
        <FlatList
          data={contacts}
          renderItem={renderContact}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  headerButtons: {
    flexDirection: 'row',
  },
  headerButton: {
    paddingHorizontal: 12,
  },
  list: {
    paddingVertical: 10,
  },
  contactItem: {
    flexDirection: 'row',
    padding: 15,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
    alignItems: 'center',
  },
  avatarContainer: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#4A90E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
    position: 'relative',
  },
  avatarText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  statusIndicator: {
    width: 14,
    height: 14,
    borderRadius: 7,
    position: 'absolute',
    bottom: 0,
    right: 0,
    borderWidth: 2,
    borderColor: 'white',
  },
  onlineIndicator: {
    backgroundColor: '#4CAF50',
  },
  offlineIndicator: {
    backgroundColor: '#9E9E9E',
  },
  contactDetails: {
    flex: 1,
  },
  contactName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  lastMessage: {
    fontSize: 14,
    color: '#666',
  },
  noMessages: {
    fontSize: 14,
    color: '#999',
    fontStyle: 'italic',
  },
  timestamp: {
    fontSize: 12,
    color: '#999',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  emptyText: {
    fontSize: 18,
    color: '#666',
    marginTop: 20,
    marginBottom: 10,
  },
  emptySubText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
  connectionWarning: {
    backgroundColor: '#FF9800',
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectionWarningText: {
    color: 'white',
    marginLeft: 5,
    fontSize: 14,
  },
});

export default ChatListScreen;
